import { clamp, ease, type BirdState } from './flight';
import { SEAT_HEIGHT, type Seat } from './furniture';
import { nextRandom, type RandomState } from './random';
import type { Person, Player, StreetLife } from './street-life';
import type { WalkNode } from './streets';

const WALK_SPEED = { min: 1.1, max: 1.7 };
const HEIGHT = { min: 1.5, max: 1.95 };
/** Nobody is taller. */
export const MAX_PERSON_HEIGHT = HEIGHT.max;
/** From the bench up to the top of the head of somebody who sits, as a share of their height. */
export const SEATED_BODY = 0.564;
/** How far the hips and the head of somebody who sits are behind the feet, in metres for everybody. */
export const SEAT_BEHIND = 0.33;
/** Everyone keeps this far to the right of the line they walk along, so that people who meet pass each other. */
const SIDE = { min: 0.3, max: 1 };
/** Nobody gets further from the walking graph. Leaves 0.55 m to walls and 0.3 m to the furniture. */
export const MAX_SIDE = SIDE.max;
const LOOKS = 2 ** 31;
const START_GAP = 1;
const START_ATTEMPTS = 10;

/** How long a person jumps with hands on head, and when the whole reaction ends. In between they shake a fist. */
export const JUMP_DURATION = 1;
export const OUTRAGE_DURATION = 3;
/** A startled person jumps just as long, and then looks around with hands on head until this time. */
export const STARTLE_DURATION = 3;
/** Faster walk of a dirty person. */
const HURRY = 1.5;

const ACCELERATION = 4;
const TURN_RATE = 4;
const FACE_RESPONSE = 8;
/** Distance covered in two paces, which is one full turn of `stride`, as a share of the height. */
export const STRIDE_LENGTH = 0.82;
/** A person who has to turn around does so almost on the spot. */
const TURNING_PACE = 0.1;

/** People choose where to go next this far before a node, which leaves room for the widest turn. */
const CHOOSE_DISTANCE = 1.9;
/** Right turns hug the building; left turns are wide, but stay inside the rounded kerb. */
const RIGHT_TURN_RADIUS = 0.7;
const LEFT_TURN_RADIUS = 1.3;
/** Closer than this to the lane is near enough. */
const ON_LINE = 0.001;
/** Smooths the end of a turn or a sidestep, in radians per metre. */
const LINE_GAIN = 3;
/** Steepest angle to the line in a sidestep. */
const SIDESTEP_ANGLE = 0.5;
/** More than this is a turn at a corner. */
const CORNER_ANGLE = 1;

/** Space kept between the middles of two people, and of a person and the bird. */
const GAP = 0.6;
/** People look at a square around the point this far ahead. */
const LOOK_CENTRE = 1;
const LOOK_REACH = 1.3;
/** Someone who would be reached later is not in the way yet, in seconds. */
const LOOK_TIME = 2.5;
const MIN_CLOSING_SPEED = 0.05;
/** The area directly ahead in which a person slows down. */
const BLOCKED_AHEAD = 0.9;
const BLOCKED_ASIDE = 0.4;
/** Nobody waits completely, so that a crowd cannot get stuck. */
const CREEP = 0.25;
/** People closer than this drift apart, at up to this speed. */
const CROWDED = 0.5;
const PUSH_SPEED = 1;
/** Only a bird on the ground, or about to touch it, is in the way. */
const BIRD_REACH = 1;

/** The grid of neighbours repeats, which is harmless because its copies are further apart than people look. */
const CELL = 4;
const CELLS_PER_SIDE = 128;
const MAX_OBSTACLES = 12;
const ROUNDING = 1e-6;

const between = (random: RandomState, { min, max }: { min: number; max: number }) =>
  min + (max - min) * nextRandom(random);

/** The same angle in [-PI, PI]. */
const wrap = (angle: number) => angle - Math.round(angle / (2 * Math.PI)) * 2 * Math.PI;

/**
 * Whether the person sits, now or this many seconds later if nothing else happens to them. Every reaction makes them
 * jump up, and they sit down when it is over.
 */
export const isSeated = ({ seat, reaction, reactionAge }: Person, seconds = 0): boolean =>
  seat >= 0 &&
  (reaction === 'none' || reactionAge + seconds >= (reaction === 'outraged' ? OUTRAGE_DURATION : STARTLE_DURATION));

/** Top of the head above the ground, now or later. */
export const headHeight = (person: Person, seconds = 0): number =>
  isSeated(person, seconds) ? SEAT_HEIGHT + SEATED_BODY * person.height : person.height;

/** How far the middle of the body and the head are behind the feet, against the yaw: 0 for everybody who stands. */
export const bodyBehind = (person: Person, seconds = 0): number => (isSeated(person, seconds) ? SEAT_BEHIND : 0);

/**
 * Spreads people evenly over the streets. The last `sitters` of them sit, each on another one of the `seats`; fewer
 * when there are not enough seats.
 */
export function createPeople(
  graph: readonly WalkNode[],
  count: number,
  random: RandomState,
  seats: readonly Seat[] = [],
  sitters = 0,
): Person[] {
  const links = graph.flatMap((node, from) =>
    node.links.map(({ to }) => {
      const dx = graph[to]!.x - node.x;
      const dz = graph[to]!.z - node.z;
      return { from, to, dx, dz, length: Math.hypot(dx, dz) };
    }),
  );
  const total = links.reduce((sum, { length }) => sum + length, 0);
  const place = () => {
    let distance = nextRandom(random) * total;
    const link = links.find(({ length }) => (distance -= length) < 0) ?? links.at(-1)!;
    const share = nextRandom(random);
    const side = between(random, SIDE);
    const { from, to, dx, dz, length } = link;
    const x = graph[from]!.x + dx * share - (dz / length) * side;
    const z = graph[from]!.z + dz * share + (dx / length) * side;
    return { from, to, side, x, z, yaw: Math.atan2(dx, -dz), seat: -1 };
  };
  const freeSeats = seats.map((seat, index) => ({ ...seat, index }));
  const takeSeat = () => {
    const [{ x, z, yaw, index }] = freeSeats.splice(Math.floor(nextRandom(random) * freeSeats.length), 1) as [
      (typeof freeSeats)[number],
    ];
    return { from: -1, to: -1, side: 0, x, z, yaw, seat: index };
  };

  const people: Person[] = [];
  const walkers = count - Math.min(sitters, seats.length);
  for (let id = 0; id < count; id++) {
    const sits = id >= walkers;
    let start = sits ? takeSeat() : place();
    const isCrowded = () => people.some(({ x, z }) => (x - start.x) ** 2 + (z - start.z) ** 2 < START_GAP ** 2);
    for (let i = 1; !sits && i < START_ATTEMPTS && isCrowded(); i++) start = place();
    const walkSpeed = sits ? 0 : between(random, WALK_SPEED);
    people.push({
      id,
      ...start,
      previousX: start.x,
      previousZ: start.z,
      previousYaw: start.yaw,
      speed: walkSpeed,
      walkSpeed,
      height: between(random, HEIGHT),
      look: Math.floor(nextRandom(random) * LOOKS),
      stride: nextRandom(random) * 2 * Math.PI,
      reaction: 'none',
      reactionAge: 0,
      dirtyFor: 0,
      peckSafeFor: 0,
      provokedBy: -1,
    });
  }
  return people;
}

// Scratch memory, refilled before every use, so that a step allocates nothing.

/** Index of the first person in each cell, and of the next one in the same cell; -1 ends the list. */
const firstInCell = new Int32Array(CELLS_PER_SIDE ** 2);
let nextInCell = new Int32Array(0);
/** Everyone's position at the start of the step: x and z in turn. */
let positions = new Float64Array(0);

const cellOf = (value: number) => Math.floor(value / CELL);
const cellIndex = (cellX: number, cellZ: number) =>
  (cellX & (CELLS_PER_SIDE - 1)) * CELLS_PER_SIDE + (cellZ & (CELLS_PER_SIDE - 1));

/** The line that a person follows, and the person relative to it. */
const line = { dx: 0, dz: 0, length: 0, along: 0, lateral: 0 };

/** Where the person faces. */
const forward = { x: 0, z: 0 };

/** Where others will be, sideways from the line, when the person reaches them. */
const obstacles = new Float64Array(MAX_OBSTACLES);
const surroundings = {
  obstacles: 0,
  /** Highest speed that does not run into someone directly ahead. */
  maxSpeed: 0,
  pushX: 0,
  pushZ: 0,
};

function fillGrid(people: readonly Person[]): void {
  if (nextInCell.length < people.length) {
    nextInCell = new Int32Array(people.length);
    positions = new Float64Array(people.length * 2);
  }
  firstInCell.fill(-1);
  for (let i = 0; i < people.length; i++) {
    const person = people[i]!;
    const cell = cellIndex(cellOf(person.x), cellOf(person.z));
    nextInCell[i] = firstInCell[cell]!;
    firstInCell[cell] = i;
    positions[i * 2] = person.x;
    positions[i * 2 + 1] = person.z;
  }
}

function face(yaw: number): void {
  forward.x = Math.sin(yaw);
  forward.z = -Math.cos(yaw);
}

/** Angle from `line` to `forward`, positive to the right. */
function angleToLine(): number {
  const sine = forward.z * line.dx - forward.x * line.dz;
  const cosine = forward.x * line.dx + forward.z * line.dz;
  // Most people walk exactly along their line, so this saves most of the work.
  return cosine > 0 && Math.abs(sine) < ROUNDING ? 0 : Math.atan2(sine, cosine);
}

function measureLine(person: Person, graph: readonly WalkNode[]): void {
  const from = graph[person.from]!;
  const to = graph[person.to]!;
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  line.length = Math.sqrt(dx * dx + dz * dz);
  line.dx = dx / line.length;
  line.dz = dz / line.length;
  const x = person.x - from.x;
  const z = person.z - from.z;
  line.along = x * line.dx + z * line.dz;
  line.lateral = z * line.dx - x * line.dz;
}

/** Any way on, except straight back. */
function chooseNext(person: Person, graph: readonly WalkNode[], random: RandomState): void {
  const { links } = graph[person.to]!;
  let choice = Math.floor(nextRandom(random) * (links.length - 1));
  let next = person.from;
  for (let i = 0; i < links.length; i++) {
    const { to } = links[i]!;
    if (to !== person.from && choice-- === 0) next = to;
  }
  person.from = person.to;
  person.to = next;
}

/** Notes how someone else affects a person who wants to walk at this speed along `line`. */
function consider(
  person: Person,
  wantedSpeed: number,
  x: number,
  z: number,
  yaw: number,
  speed: number,
  givesWay: boolean,
): void {
  const dx = x - person.previousX;
  const dz = z - person.previousZ;
  const vx = Math.sin(yaw) * speed;
  const vz = -Math.cos(yaw) * speed;

  const along = dx * line.dx + dz * line.dz;
  const closing = wantedSpeed - (vx * line.dx + vz * line.dz);
  if (along > -GAP / 2 && surroundings.obstacles < MAX_OBSTACLES) {
    const time = along <= 0 ? 0 : closing > MIN_CLOSING_SPEED ? along / closing : Infinity;
    if (time < LOOK_TIME) {
      // Someone on the same line only sidesteps for a moment; only those who cross it keep moving sideways.
      const sideways = vz * line.dx - vx * line.dz;
      const crosses = Math.abs(sideways) > Math.abs(vx * line.dx + vz * line.dz);
      obstacles[surroundings.obstacles++] =
        line.lateral + dz * line.dx - dx * line.dz + (crosses ? sideways * time : 0);
    }
  }

  const ahead = dx * forward.x + dz * forward.z;
  const aside = dz * forward.x - dx * forward.z;
  const theirSpeed = vx * forward.x + vz * forward.z;
  // Of two people who cross each other's way only one slows down. Everyone slows down behind a slower person.
  if (ahead > 0 && ahead < BLOCKED_AHEAD && Math.abs(aside) < BLOCKED_ASIDE && (!givesWay || theirSpeed > 0)) {
    surroundings.maxSpeed = Math.min(surroundings.maxSpeed, Math.max(theirSpeed, CREEP));
  }

  const distance = Math.sqrt(dx * dx + dz * dz);
  if (distance < CROWDED && distance > 0) {
    const push = (PUSH_SPEED * (1 - distance / CROWDED)) / distance;
    surroundings.pushX -= dx * push;
    surroundings.pushZ -= dz * push;
  }
}

function lookAround(person: Person, index: number, people: readonly Person[], players: readonly Player[], wantedSpeed: number): void {
  surroundings.obstacles = 0;
  surroundings.maxSpeed = Infinity;
  surroundings.pushX = 0;
  surroundings.pushZ = 0;
  const centreX = person.x + forward.x * LOOK_CENTRE;
  const centreZ = person.z + forward.z * LOOK_CENTRE;

  const lastX = cellOf(centreX + LOOK_REACH);
  const lastZ = cellOf(centreZ + LOOK_REACH);
  for (let cellX = cellOf(centreX - LOOK_REACH); cellX <= lastX; cellX++) {
    for (let cellZ = cellOf(centreZ - LOOK_REACH); cellZ <= lastZ; cellZ++) {
      for (let i = firstInCell[cellIndex(cellX, cellZ)]!; i >= 0; i = nextInCell[i]!) {
        if (i === index) continue;
        const x = positions[i * 2]!;
        const z = positions[i * 2 + 1]!;
        if (Math.abs(x - centreX) > LOOK_REACH || Math.abs(z - centreZ) > LOOK_REACH) continue;
        const { previousYaw: yaw, speed } = people[i]!;
        consider(person, wantedSpeed, x, z, yaw, speed, speed > CREEP && i > index);
      }
    }
  }
  for (let i = 0; i < players.length; i++) {
    const { bird } = players[i]!;
    if (bird.mode === 'flying' || bird.y > BIRD_REACH) continue;
    // In the river, also right under the people on a bridge.
    if (bird.y < 0) continue;
    if (Math.abs(bird.x - centreX) > LOOK_REACH || Math.abs(bird.z - centreZ) > LOOK_REACH) continue;
    consider(person, wantedSpeed, bird.x, bird.z, bird.yaw, bird.speed, false);
  }
}

function isFree(lane: number): boolean {
  if (Math.abs(lane) > MAX_SIDE) return false;
  for (let i = 0; i < surroundings.obstacles; i++) {
    if (Math.abs(lane - obstacles[i]!) < GAP - ROUNDING) return false;
  }
  return true;
}

/** The free lane nearest to the person's own side and to where they are now; their own side if none is free. */
function findLane(side: number): number {
  if (isFree(side)) return side;
  let best = side;
  let lowestCost = Infinity;
  for (let i = 0; i < surroundings.obstacles; i++) {
    for (let direction = -1; direction <= 1; direction += 2) {
      const lane = obstacles[i]! + direction * GAP;
      // The second part keeps people from changing their mind halfway.
      const cost = Math.abs(lane - side) + Math.abs(lane - line.lateral);
      if (cost >= lowestCost || !isFree(lane)) continue;
      best = lane;
      lowestCost = cost;
    }
  }
  return best;
}

/** Angle to the line, positive to the right, that leads to the lane in an arc. */
function approachAngle(lane: number, angle: number): number {
  const error = lane - line.lateral;
  const distance = Math.abs(error);
  if (distance < ON_LINE) return 0;
  const radius = error > 0 ? LEFT_TURN_RADIUS : RIGHT_TURN_RADIUS;
  const arc = Math.acos(Math.max(0, 1 - distance / radius));
  const steepest = angle > CORNER_ANGLE ? Math.PI / 2 : Math.max(SIDESTEP_ANGLE, angle);
  return Math.sign(error) * Math.min(arc, LINE_GAIN * distance, steepest);
}

/** The point of a link that is nearest to a person, and the squared distance to it. */
const nearest = { x: 0, z: 0, squared: 0 };
function measureLink(x: number, z: number, from: WalkNode, to: WalkNode): void {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const share = clamp(((x - from.x) * dx + (z - from.z) * dz) / (dx * dx + dz * dz), 0, 1);
  nearest.x = from.x + dx * share;
  nearest.z = from.z + dz * share;
  nearest.squared = (x - nearest.x) ** 2 + (z - nearest.z) ** 2;
}

/** Holds a person near the links at the node they come from, which keeps them out of walls and off the road. */
function keepOnPavement(person: Person, graph: readonly WalkNode[]): void {
  const from = graph[person.from]!;
  measureLink(person.x, person.z, from, graph[person.to]!);
  if (nearest.squared <= MAX_SIDE ** 2) return;
  let { x, z, squared } = nearest;
  for (let i = 0; i < from.links.length; i++) {
    measureLink(person.x, person.z, from, graph[from.links[i]!.to]!);
    if (nearest.squared <= MAX_SIDE ** 2) return;
    if (nearest.squared < squared) ({ x, z, squared } = nearest);
  }
  const scale = MAX_SIDE / Math.sqrt(squared);
  person.x = x + (person.x - x) * scale;
  person.z = z + (person.z - z) * scale;
}

/** Walks towards `forward`. */
function advance(person: Person, wantedSpeed: number, graph: readonly WalkNode[], dt: number): void {
  person.speed += clamp(wantedSpeed - person.speed, -ACCELERATION * dt, ACCELERATION * dt);
  const distance = person.speed * dt;
  person.x += forward.x * distance;
  person.z += forward.z * distance;
  const stride = person.stride + (2 * Math.PI * distance) / (STRIDE_LENGTH * person.height);
  person.stride = stride % (2 * Math.PI);
  keepOnPavement(person, graph);
}

function stepWalker(
  person: Person,
  index: number,
  life: StreetLife,
  graph: readonly WalkNode[],
  players: readonly Player[],
  dt: number,
): void {
  measureLine(person, graph);
  face(person.yaw);
  let angle = angleToLine();
  // Only from the line itself, so that a person finishes one corner before the next.
  const isOnLine = Math.abs(line.lateral) <= MAX_SIDE + ROUNDING && Math.abs(angle) < CORNER_ANGLE;
  if (isOnLine && line.length - line.along < CHOOSE_DISTANCE) {
    chooseNext(person, graph, life.random);
    measureLine(person, graph);
    angle = angleToLine();
  }

  const wantedSpeed = person.walkSpeed * (person.dirtyFor > 0 ? HURRY : 1);
  lookAround(person, index, life.people, players, wantedSpeed);
  const lane = Math.abs(angle) > CORNER_ANGLE ? person.side : findLane(person.side);
  const turn = wrap(approachAngle(lane, Math.abs(angle)) - angle);
  if (turn !== 0) {
    person.yaw += clamp(turn, -TURN_RATE * dt, TURN_RATE * dt);
    face(person.yaw);
  }
  const { pushX, pushZ } = surroundings;
  const push = dt * Math.min(1, PUSH_SPEED / Math.max(ROUNDING, Math.sqrt(pushX * pushX + pushZ * pushZ)));
  person.x += pushX * push;
  person.z += pushZ * push;
  const pace = Math.max(TURNING_PACE, Math.cos(turn));
  advance(person, Math.min(wantedSpeed * pace, surroundings.maxSpeed), graph, dt);
}

/**
 * Speed at which the person gets as far along their heading in this time as they will if nobody is in the way: that of
 * now, unless they are startled. Then they stop, and walk on once they have recovered.
 */
export function averageSpeed(person: Person, seconds: number): number {
  const { speed, walkSpeed, dirtyFor, reaction, reactionAge } = person;
  if (reaction !== 'startled' || seconds <= 0) return speed;
  const braking = Math.min(seconds, speed / ACCELERATION);
  const walking = Math.max(0, seconds - Math.max(0, STARTLE_DURATION - reactionAge));
  const wantedSpeed = walkSpeed * (dirtyFor > 0 ? HURRY : 1);
  const speedingUp = Math.min(walking, wantedSpeed / ACCELERATION);
  const before = braking * (speed - (ACCELERATION * braking) / 2);
  const after = speedingUp * ((ACCELERATION * speedingUp) / 2) + (walking - speedingUp) * wantedSpeed;
  return (before + after) / seconds;
}

/** Stands still until the reaction is over. */
function stepReaction(person: Person, duration: number, graph: readonly WalkNode[], dt: number): void {
  if (person.seat < 0) {
    face(person.yaw);
    advance(person, 0, graph, dt);
  }
  if (person.reactionAge < duration) return;
  person.reaction = 'none';
  person.reactionAge = 0;
}

/** Stops, and faces the bird that did it to shake a fist at it, except for those in front of a bench. */
function stepOutrage(person: Person, graph: readonly WalkNode[], bird: BirdState | undefined, dt: number): void {
  if (bird && person.seat < 0 && person.reactionAge > JUMP_DURATION) {
    const turn = wrap(Math.atan2(bird.x - person.x, person.z - bird.z) - person.yaw);
    person.yaw += clamp(ease(0, turn, FACE_RESPONSE, dt), -TURN_RATE * dt, TURN_RATE * dt);
  }
  stepReaction(person, OUTRAGE_DURATION, graph, dt);
}

/** Everyone walks on along the streets, around each other and around every bird on the ground, unless they sit. */
export function stepPeople(
  life: StreetLife,
  graph: readonly WalkNode[],
  players: readonly Player[],
  dt: number,
): void {
  const { people } = life;
  fillGrid(people);
  for (let i = 0; i < people.length; i++) {
    const person = people[i]!;
    person.previousX = person.x;
    person.previousZ = person.z;
    person.previousYaw = person.yaw;
  }
  for (let i = 0; i < people.length; i++) {
    const person = people[i]!;
    person.dirtyFor = Math.max(0, person.dirtyFor - dt);
    person.peckSafeFor = Math.max(0, person.peckSafeFor - dt);
    if (person.reaction !== 'none') person.reactionAge += dt;
    if (person.reaction === 'outraged') stepOutrage(person, graph, players[person.provokedBy]?.bird, dt);
    else if (person.reaction === 'startled') stepReaction(person, STARTLE_DURATION, graph, dt);
    else if (person.seat < 0) stepWalker(person, i, life, graph, players, dt);
  }
}
