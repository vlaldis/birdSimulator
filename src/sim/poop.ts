import type { Building } from './city';
import { isAirborne, velocity, type BirdState } from './flight';
import { waterHeight } from './ground';
import { averageSpeed, bodyBehind, headHeight, MAX_PERSON_HEIGHT, SEAT_BEHIND } from './people';
import { addRipple, DROP_RIPPLE } from './ripples';
import { countHit, countMiss } from './score';
import type { Drop, Landing, Person, Player, Score, StreetLife } from './street-life';
import { STREET } from './streets';

const GRAVITY = 12;
/** Least time between two drops. */
export const COOLDOWN = 0.4;
/** Where a drop leaves the bird, behind the middle of its body. */
export const TAIL = 0.1;
/** Extra speed backwards of a drop from a walking bird, so that it can hit the pavement from the edge of a roof. */
const WALKING_PUSH = 1;
/** More than can be in the air at the same time in normal play. */
export const MAX_DROPS = 32;

/** Forgiving: about three times the width of a person. */
export const HIT_RADIUS = 0.7;
/**
 * A drop hits people only after falling this far, so that a walking bird cannot just stand beside them. One that lands
 * sooner, such as on the roof under a walking bird, had no chance to hit anybody and is no miss either.
 */
const MIN_FALL = 1;
/** How long a person stays dirty, and does not count again. */
export const DIRTY_TIME = 45;

export const MAX_SPLATS = 80;
export const SPLAT_LIFETIME = 90;
/** Keeps a step that ends exactly on a roof from taking it for a wall. */
const ROUNDING = 1e-6;

/**
 * A drop that would come down this close to a clean person is bent so that it hits them. People are small and the bird
 * is fast, so without help the moment to press would be too short for anybody to react to.
 */
const ASSIST_RADIUS = 2.5;
/** Largest change of the velocity, so that the bend cannot be seen in a short fall either. */
const ASSIST_SPEED = 2;
/** The point of a person that the bent path leads to, above the ground. */
const AIM_HEIGHT = 0.5;

const canDrop = ({ mode }: BirdState) => isAirborne(mode) || mode === 'walking';

/** Gives the drop the place and the velocity at which it leaves the bird. */
function launch(bird: BirdState, drop: Drop): void {
  const sine = Math.sin(bird.yaw);
  const cosine = Math.cos(bird.yaw);
  const { vx, vy, vz } = velocity(bird);
  const push = bird.mode === 'walking' ? WALKING_PUSH : 0;
  drop.x = bird.x - sine * TAIL;
  drop.y = bird.y;
  drop.z = bird.z + cosine * TAIL;
  drop.vx = vx - sine * push;
  drop.vy = vy;
  drop.vz = vz + cosine * push;
  drop.fallen = 0;
}

const emptyDrop = (id: number, owner: number): Drop => ({ id, owner, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, fallen: 0 });

/**
 * Releases one drop, unless the last one was a moment ago or the bird is falling or taking off. It goes where
 * `predictLanding` says.
 */
export function releaseDrop(
  life: StreetLife,
  players: readonly Player[],
  owner: number,
  solids: readonly Building[],
): void {
  const player = players[owner]!;
  const { bird } = player;
  if (player.cooldown > 0 || !canDrop(bird) || life.drops.length >= MAX_DROPS) return;
  const drop = emptyDrop(life.nextId++, owner);
  launch(bird, drop);
  assist(drop, life.people, solids);
  life.drops.push(drop);
  player.cooldown = COOLDOWN;
}

/** Seconds until the drop comes down to a height that its path reaches. */
const timeToHeight = ({ y, vy }: Drop, height: number) =>
  (vy + Math.sqrt(Math.max(0, vy * vy + 2 * GRAVITY * (y - height)))) / GRAVITY;

/** Seconds until a drop from below rises to a height, or Infinity. Negative for a drop that is already above it. */
function timeToRise({ y, vy }: Drop, height: number): number {
  const left = vy * vy - 2 * GRAVITY * (height - y);
  return vy > 0 && left >= 0 ? (vy - Math.sqrt(left)) / GRAVITY : Infinity;
}

/** How far the drop falls in this time; negative when it still rises. */
const fallAfter = ({ vy }: Drop, seconds: number) => (GRAVITY / 2) * seconds * seconds - vy * seconds;

// Scratch memory, so that a step allocates nothing.

/** What a drop reaches first. */
const impact = { seconds: 0, nx: 0, ny: 0, nz: 0, room: 0, ground: 0, isWater: false };
/** When a drop is within a slab between two parallel walls. */
const slab = { enter: 0, leave: 0 };

function crossSlab(offset: number, velocity: number, half: number): void {
  if (velocity === 0) {
    const isInside = Math.abs(offset) < half;
    slab.enter = isInside ? -Infinity : Infinity;
    slab.leave = isInside ? Infinity : -Infinity;
    return;
  }
  const a = (-half - offset) / velocity;
  const b = (half - offset) / velocity;
  slab.enter = Math.min(a, b);
  slab.leave = Math.max(a, b);
}

/** `room` is the smaller side of the face that it hits, `ground` the height of the street or water if it hits that. */
function setImpact(seconds: number, nx: number, ny: number, nz: number, room: number, ground = -Infinity): void {
  impact.seconds = seconds;
  impact.nx = nx;
  impact.ny = ny;
  impact.nz = nz;
  impact.room = room;
  impact.ground = ground;
  impact.isWater = false;
}

/** The street or the water that the drop comes down to if nothing is in the way. */
function setGroundImpact(drop: Drop, solids: readonly Building[]): void {
  const seconds = Math.max(0, timeToHeight(drop, 0));
  // Where the drop passes the height of the street, or is now if it is already below.
  const level = waterHeight(drop.x + drop.vx * seconds, drop.z + drop.vz * seconds, solids);
  if (level === -Infinity) {
    setImpact(seconds, 0, 1, 0, STREET, 0);
    return;
  }
  setImpact(Math.max(0, timeToHeight(drop, level)), 0, 1, 0, STREET, level);
  impact.isWater = true;
}

/** Height of the impact. Rounding never puts it below the ground. */
const impactHeight = (drop: Drop) => Math.max(impact.ground, drop.y - fallAfter(drop, impact.seconds));

/**
 * Finds the first street, water, roof, wall or underside on the exact path of a drop and writes it to `impact`. A single long step and
 * many short ones give the same result, and no speed is too fast for a thin wall.
 */
function findImpact(drop: Drop, solids: readonly Building[]): void {
  setGroundImpact(drop, solids);
  for (let i = 0; i < solids.length; i++) {
    const { x, z, width, depth, height, base, water } = solids[i]!;
    if (water) continue;
    crossSlab(drop.x - x, drop.vx, width / 2);
    const { enter: enterX, leave: leaveX } = slab;
    if (enterX >= impact.seconds || leaveX <= 0) continue;
    crossSlab(drop.z - z, drop.vz, depth / 2);
    const enter = Math.max(enterX, slab.enter);
    const leave = Math.min(leaveX, slab.leave);
    if (enter >= impact.seconds || leave <= 0 || enter >= leave) continue;

    const start = Math.max(enter, 0);
    const heightThere = drop.y - fallAfter(drop, start);
    if (heightThere > height - ROUNDING) {
      const seconds = Math.max(0, timeToHeight(drop, height));
      if (seconds < leave && seconds < impact.seconds) setImpact(seconds, 0, 1, 0, Math.min(width, depth));
    } else if (base !== undefined && heightThere < base) {
      // One that is on its way down has passed this height before it got here, and stays below.
      const seconds = timeToRise(drop, base);
      if (seconds >= start && seconds < leave && seconds < impact.seconds) setImpact(seconds, 0, -1, 0, Math.min(width, depth));
    } else if (enterX > slab.enter) {
      setImpact(start, -Math.sign(drop.vx), 0, 0, Math.min(depth, height - (base ?? 0)));
    } else if (drop.vz !== 0) {
      setImpact(start, 0, 0, -Math.sign(drop.vz), Math.min(width, height - (base ?? 0)));
    } else {
      // Released straight down inside a box.
      setImpact(start, 0, 1, 0, Math.min(width, depth));
    }
  }
}

/** Bends the path of a new drop to the nearest clean person who will be close to it, if no wall or roof is in the way. */
function assist(drop: Drop, people: readonly Person[], solids: readonly Building[]): void {
  if (drop.y <= AIM_HEIGHT + MIN_FALL) return;
  const seconds = timeToHeight(drop, AIM_HEIGHT);
  const x = drop.x + drop.vx * seconds;
  const z = drop.z + drop.vz * seconds;
  let { vx, vz } = drop;
  let nearest = Math.min(ASSIST_RADIUS, ASSIST_SPEED * seconds);
  for (let i = 0; i < people.length; i++) {
    const person = people[i]!;
    if (person.dirtyFor > 0) continue;
    const walk = averageSpeed(person, seconds) * seconds - bodyBehind(person, seconds);
    const reach = nearest + Math.abs(walk);
    if (Math.abs(person.x - x) > reach || Math.abs(person.z - z) > reach) continue;
    const thereX = person.x + Math.sin(person.yaw) * walk;
    const thereZ = person.z - Math.cos(person.yaw) * walk;
    const distance = Math.sqrt((thereX - x) ** 2 + (thereZ - z) ** 2);
    if (distance >= nearest) continue;
    drop.vx = (thereX - drop.x) / seconds;
    drop.vz = (thereZ - drop.z) / seconds;
    findImpact(drop, solids);
    if (impact.seconds < seconds) continue;
    nearest = distance;
    ({ vx, vz } = drop);
  }
  drop.vx = vx;
  drop.vz = vz;
}

/**
 * Seconds until the drop hits someone who moves at this velocity, or Infinity. Below the street it hits nobody. `later` is when it arrives, which tells
 * whether somebody with a seat sits by then.
 */
function timeToPerson(drop: Drop, person: Person, vx: number, vz: number, later: number): number {
  const behind = bodyBehind(person, later);
  const x = drop.x - person.x + Math.sin(person.yaw) * behind;
  const z = drop.z - person.z - Math.cos(person.yaw) * behind;
  const relativeX = drop.vx - vx;
  const relativeZ = drop.vz - vz;
  const a = relativeX * relativeX + relativeZ * relativeZ;
  const b = x * relativeX + z * relativeZ;
  const c = x * x + z * z - HIT_RADIUS * HIT_RADIUS;
  let enter = -Infinity;
  let leave = Infinity;
  if (a > 0) {
    const discriminant = b * b - a * c;
    if (discriminant < 0) return Infinity;
    const root = Math.sqrt(discriminant);
    enter = (-b - root) / a;
    leave = (-b + root) / a;
  } else if (c > 0) return Infinity;
  const top = Math.min(headHeight(person, later), drop.y + drop.fallen - MIN_FALL);
  const seconds = Math.max(enter, drop.y <= top ? 0 : timeToHeight(drop, top), 0);
  return seconds <= Math.min(leave, timeToHeight(drop, 0)) ? seconds : Infinity;
}

function hitPerson(person: Person, owner: number, score: Score): void {
  countHit(score, person);
  person.provokedBy = owner;
  person.dirtyFor = DIRTY_TIME;
  if (person.reaction === 'outraged') return;
  person.reaction = 'outraged';
  person.reactionAge = 0;
}

function addSplat(life: StreetLife, drop: Drop): void {
  const { nx, ny, nz, room, seconds } = impact;
  if (life.splats.length >= MAX_SPLATS) life.splats.shift();
  life.splats.push({
    id: life.nextId++,
    x: drop.x + drop.vx * seconds,
    y: impactHeight(drop),
    z: drop.z + drop.vz * seconds,
    nx,
    ny,
    nz,
    room,
    age: 0,
  });
}

/** Moves a drop by one step. Returns false when it has hit something. */
function stepDrop(life: StreetLife, drop: Drop, score: Score, solids: readonly Building[], dt: number): boolean {
  findImpact(drop, solids);
  const limit = Math.min(impact.seconds, dt);
  const fall = fallAfter(drop, dt);
  if (drop.y - fall <= MAX_PERSON_HEIGHT) {
    let victim: Person | null = null;
    let soonest = limit;
    for (let i = 0; i < life.people.length; i++) {
      const person = life.people[i]!;
      const seconds = timeToPerson(drop, person, 0, 0, 0);
      if (seconds > soonest || (victim && seconds === soonest)) continue;
      victim = person;
      soonest = seconds;
    }
    if (victim) {
      hitPerson(victim, drop.owner, score);
      return false;
    }
  }
  if (impact.seconds <= dt) {
    const { seconds, isWater } = impact;
    if (isWater) addRipple(life, drop.x + drop.vx * seconds, impact.ground, drop.z + drop.vz * seconds, DROP_RIPPLE);
    else addSplat(life, drop);
    if (drop.fallen + fallAfter(drop, seconds) >= MIN_FALL) countMiss(score);
    return false;
  }
  drop.x += drop.vx * dt;
  drop.y -= fall;
  drop.z += drop.vz * dt;
  drop.vy -= GRAVITY * dt;
  drop.fallen += fall;
  return true;
}

/** Advances drops and splats, and the cooldown and the time since the last hit of every player. */
export function stepPoop(
  life: StreetLife,
  players: readonly Player[],
  solids: readonly Building[],
  dt: number,
): void {
  const { drops, splats } = life;
  for (let i = 0; i < players.length; i++) {
    const player = players[i]!;
    player.cooldown = Math.max(0, player.cooldown - dt);
    if (player.score.lastHitPerson >= 0) player.score.lastHitAge += dt;
  }

  for (let i = 0; i < splats.length; i++) splats[i]!.age += dt;
  while (splats.length > 0 && splats[0]!.age >= SPLAT_LIFETIME) splats.shift();

  let kept = 0;
  for (let i = 0; i < drops.length; i++) {
    const drop = drops[i]!;
    if (stepDrop(life, drop, players[drop.owner]!.score, solids, dt)) drops[kept++] = drop;
  }
  drops.length = kept;
}

const predicted = emptyDrop(-1, -1);

/**
 * Writes to `out` where a drop released now would land. Returns false, without touching `out`, when the bird cannot
 * drop anything now. The landing is on the street, water, roof or wall, even if a person is in the way.
 */
export function predictLanding(
  bird: BirdState,
  people: readonly Person[],
  solids: readonly Building[],
  out: Landing,
): boolean {
  if (!canDrop(bird)) return false;
  launch(bird, predicted);
  assist(predicted, people, solids);
  findImpact(predicted, solids);
  const { seconds, nx, ny, nz } = impact;
  out.x = predicted.x + predicted.vx * seconds;
  out.y = impactHeight(predicted);
  out.z = predicted.z + predicted.vz * seconds;
  out.nx = nx;
  out.ny = ny;
  out.nz = nz;
  out.seconds = seconds;
  out.willHit = false;
  // A landing above everybody's head hits nobody.
  if (out.y > MAX_PERSON_HEIGHT) return true;
  // The last part of the path, low enough to hit anybody.
  const lowTime = predicted.y > MAX_PERSON_HEIGHT ? seconds - timeToHeight(predicted, MAX_PERSON_HEIGHT) : seconds;
  const flat = Math.sqrt(predicted.vx * predicted.vx + predicted.vz * predicted.vz);
  for (let i = 0; i < people.length && !out.willHit; i++) {
    const person = people[i]!;
    const speed = averageSpeed(person, seconds);
    const reach = HIT_RADIUS + lowTime * flat + speed * seconds + SEAT_BEHIND;
    if (Math.abs(person.x - out.x) > reach || Math.abs(person.z - out.z) > reach) continue;
    const vx = Math.sin(person.yaw) * speed;
    const vz = -Math.cos(person.yaw) * speed;
    out.willHit = timeToPerson(predicted, person, vx, vz, seconds) <= seconds;
  }
  return true;
}
