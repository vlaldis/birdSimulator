import type { Building } from './city';
import { isPathFree } from './collision';
import { clamp, isAirborne, MAX_PITCH, MAX_TURN_RATE, type BirdIntent, type BirdState } from './flight';
import type { Attack, Person, Player, StreetLife } from './street-life';

/** Least time between the starts of two attacks. */
export const ATTACK_COOLDOWN = 0.6;
/** How long the beak snaps. */
export const PECK_DURATION = 0.3;
/** A swoop that has not reached the person by now gives up. */
export const SWOOP_TIME = 1.5;
/** How long a pecked person is left alone. */
export const PECK_SAFE_TIME = 10;

/** A swoop starts at most this far from the head, in metres. */
export const SWOOP_RANGE = 15;
/** A bird that has braked to land gets only this far in time: metres, and more per m/s of its speed. */
const SLOW_RANGE = 7;
const SLOW_RANGE_PER_SPEED = 0.8;
/** Largest angle to the side of the heading at which a swoop starts. */
const SWOOP_ANGLE = 0.5;
/** The bird flies on along its course for about this long before it follows the swoop, in seconds. */
const SWOOP_LAG = 0.1;
/** How far it then gets off that course, sideways and up or down, as a share of the squared distance over the speed. */
const SWOOP_BEND = 0.7;
const SWOOP_SINK = 2;
/** Steepest way down to a head that a swoop can follow. */
const SWOOP_STEEPNESS = 0.6;
/** Solids stay at least this far from the straight line of a swoop. More than the radius of the bird, which cuts corners. */
const SWOOP_ROOM = 0.4;
/** Room that the bird needs behind the person, in metres. */
const SWOOP_EXIT = 8;
/** The bird aims this far above the top of the head, so that it skims the hair instead of flying through the face. */
const ABOVE_HEAD = 0.1;
/** The beak reaches the head from this far, measured from the middle of the bird. */
const PECK_REACH = 0.7;

/** A walking bird pecks anybody whose middle is this close ahead. */
export const WALK_REACH = 0.9;
const WALK_ANGLE = 0.9;
/** A bird higher than this stands on a roof, far above everybody. */
const STREET_HEIGHT = 0.5;

/** Turning speed per radian off the course, and how far the nose leads the wanted pitch, which it follows slowly. */
const TURN_GAIN = 4;
const PITCH_LEAD = 1;
/** Somebody straight ahead is preferred to somebody this much closer per radian to the side, in metres. */
const METRES_PER_RADIAN = 10;
/** The marked person stays marked until somebody else is better by this much, in metres. */
const KEEP_TARGET = 2;

export const createAttack = (): Attack => ({ phase: 'idle', age: 0, cooldown: 0, target: -1, returnYaw: null });

const isPeckable = ({ reaction, peckSafeFor }: Person) => reaction === 'none' && peckSafeFor === 0;

const canAttack = ({ mode }: BirdState) => isAirborne(mode) || mode === 'walking';

/** Ids equal the indices of `people`. Undefined when nobody can be pecked any more, such as after another player did. */
function findTarget({ people }: StreetLife, { target }: Attack): Person | undefined {
  const person = people[target];
  return person && isPeckable(person) ? person : undefined;
}

function enter(attack: Attack, phase: Attack['phase'], target: number): void {
  attack.phase = phase;
  attack.age = 0;
  attack.target = target;
}

/** A peck gives no point and leaves the series alone. */
function peck(attack: Attack, person: Person, owner: number): void {
  person.reaction = 'startled';
  person.reactionAge = 0;
  person.peckSafeFor = PECK_SAFE_TIME;
  person.provokedBy = owner;
  enter(attack, 'peck', person.id);
}

/** What the bird sees of one head, filled by `look`. Scratch memory, so that a step allocates nothing. */
const view = {
  /** Metres forward and to the right of the bird, along the ground. */
  ahead: 0,
  aside: 0,
  /** Metres above the bird, to the point that a swoop aims at. */
  above: 0,
};

/** Looks at where the person will be after walking on for this long. */
function look({ x, y, z, yaw }: BirdState, person: Person, seconds = 0): void {
  const walk = person.speed * seconds;
  const dx = person.x + Math.sin(person.yaw) * walk - x;
  const dz = person.z - Math.cos(person.yaw) * walk - z;
  const sine = Math.sin(yaw);
  const cosine = Math.cos(yaw);
  view.ahead = dx * sine - dz * cosine;
  view.aside = dx * cosine + dz * sine;
  view.above = person.height + ABOVE_HEAD - y;
}

/** How good a target the person just looked at is, in metres; less is better. Infinity is out of reach. */
function rate({ mode, speed, pitch }: BirdState): number {
  const { ahead, aside, above } = view;
  if (ahead <= 0) return Infinity;
  const flat = Math.sqrt(ahead * ahead + aside * aside);
  const angle = Math.atan2(Math.abs(aside), ahead);
  if (mode === 'walking') {
    return flat <= WALK_REACH && angle <= WALK_ANGLE ? flat : Infinity;
  }
  const distance = Math.sqrt(flat * flat + above * above);
  const range = Math.min(SWOOP_RANGE, SLOW_RANGE + speed * SLOW_RANGE_PER_SPEED);
  if (distance > range || angle > SWOOP_ANGLE) return Infinity;
  if (Math.abs(above) > PECK_REACH / 2 + flat * Math.tan(SWOOP_STEEPNESS)) return Infinity;
  const bend = Math.max(0, ahead - speed * SWOOP_LAG) ** 2 / speed;
  if (Math.abs(aside) > PECK_REACH / 2 + SWOOP_BEND * bend) return Infinity;
  if (Math.abs(above - ahead * Math.tan(pitch)) > PECK_REACH / 2 + SWOOP_SINK * bend) return Infinity;
  return distance + angle * METRES_PER_RADIAN;
}

/** Whether no wall is in the way of a swoop, nor so close behind the person that the player could not turn away. */
function hasRoom({ x, y, z }: BirdState, person: Person, solids: readonly Building[]): boolean {
  const height = person.height + ABOVE_HEAD;
  const dx = person.x - x;
  const dz = person.z - z;
  const more = SWOOP_EXIT / Math.hypot(dx, dz);
  return (
    isPathFree(x, y, z, person.x, height, person.z, SWOOP_ROOM, solids) &&
    isPathFree(person.x, height, person.z, person.x + dx * more, height, person.z + dz * more, SWOOP_ROOM, solids)
  );
}

/** Id of the person that an attack would reach now, or -1. */
function chooseTarget(
  { people }: StreetLife,
  bird: BirdState,
  current: number,
  solids: readonly Building[],
): number {
  const isWalking = bird.mode === 'walking';
  if (!canAttack(bird) || (isWalking && bird.y > STREET_HEIGHT)) return -1;
  const reach = isWalking ? WALK_REACH : SWOOP_RANGE;
  let chosen = -1;
  let best = Infinity;
  for (let i = 0; i < people.length; i++) {
    const person = people[i]!;
    if (Math.abs(person.x - bird.x) > reach || Math.abs(person.z - bird.z) > reach || !isPeckable(person)) continue;
    look(bird, person);
    const rating = rate(bird) - (person.id === current ? KEEP_TARGET : 0);
    if (rating >= best) continue;
    const isFree = isWalking
      ? isPathFree(bird.x, bird.y, bird.z, person.x, bird.y, person.z, 0, solids)
      : hasRoom(bird, person, solids);
    if (!isFree) continue;
    chosen = person.id;
    best = rating;
  }
  return chosen;
}

/**
 * Attacks the marked person: a flying or landing bird begins a swoop, a walking one pecks at once. Without a target the
 * beak only snaps. A press during an attack, soon after the last one, in a fall or in a take-off is lost.
 */
export function startAttack(life: StreetLife, players: readonly Player[], owner: number): void {
  const { attack, bird } = players[owner]!;
  if (attack.phase !== 'idle' || attack.cooldown > 0 || !canAttack(bird)) return;
  attack.cooldown = ATTACK_COOLDOWN;
  const person = findTarget(life, attack);
  if (!person) enter(attack, 'peck', -1);
  else if (bird.mode === 'walking') peck(attack, person, owner);
  else {
    enter(attack, 'swoop', person.id);
    attack.returnYaw = bird.yaw;
  }
}

const turnBy = (angle: number) => clamp((angle * TURN_GAIN) / MAX_TURN_RATE, -1, 1);

/**
 * The player's own intent, or during a swoop the one that steers to the target. Just after a swoop the bird also turns
 * back along the street by itself, because people walk close to the walls; the player's turn is added to that.
 */
export function steerAttack(life: StreetLife, { attack, bird }: Player, intent: BirdIntent): BirdIntent {
  if (attack.phase === 'peck' && attack.returnYaw !== null && isAirborne(bird.mode)) {
    return { ...intent, turn: clamp(intent.turn + turnBy(attack.returnYaw - bird.yaw), -1, 1) };
  }
  const person = attack.phase === 'swoop' && findTarget(life, attack);
  if (!person) return intent;
  look(bird, person);
  look(bird, person, Math.hypot(view.ahead, view.aside, view.above) / Math.max(bird.speed, 1));
  const pitch = Math.atan2(view.above, Math.hypot(view.ahead, view.aside));
  return {
    turn: turnBy(Math.atan2(view.aside, view.ahead)),
    climb: clamp((pitch + (pitch - bird.pitch) * PITCH_LEAD) / MAX_PITCH, -1, 1),
    takeOff: false,
    swoops: true,
  };
}

/** Pecks when the bird is there. A swoop that cannot succeed any more ends with a snap of the beak. */
function stepSwoop(life: StreetLife, player: Player, owner: number): void {
  const { attack, bird } = player;
  if (!isAirborne(bird.mode)) {
    enter(attack, 'idle', -1);
    attack.returnYaw = null;
    return;
  }
  const person = findTarget(life, attack);
  if (person) {
    look(bird, person);
    if (Math.hypot(view.ahead, view.aside, view.above) <= PECK_REACH) peck(attack, person, owner);
    else if (view.ahead > 0 && attack.age < SWOOP_TIME) return;
  }
  if (attack.phase === 'swoop') enter(attack, 'peck', -1);
  // Down that was held all the time is not a wish to land here.
  player.bird = { ...bird, holdsDown: true };
}

/** Pecks, ends a swoop or a peck, and marks the next target. Call after the birds and the people have moved. */
export function stepAttack(
  life: StreetLife,
  players: readonly Player[],
  owner: number,
  solids: readonly Building[],
  dt: number,
): void {
  const player = players[owner]!;
  const { attack } = player;
  attack.cooldown = Math.max(0, attack.cooldown - dt);
  if (attack.phase !== 'idle') attack.age += dt;
  if (attack.phase === 'swoop') stepSwoop(life, player, owner);
  else if (attack.phase === 'peck' && attack.age >= PECK_DURATION) {
    enter(attack, 'idle', -1);
    attack.returnYaw = null;
  }
  if (attack.phase !== 'idle') return;
  attack.target = attack.cooldown > 0 ? -1 : chooseTarget(life, player.bird, attack.target, solids);
}
