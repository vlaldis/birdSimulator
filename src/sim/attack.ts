import { stepBird } from './bird';
import type { Building } from './city';
import { isPathFree } from './collision';
import { clamp, isAirborne, MAX_PITCH, MAX_TURN_RATE, type BirdIntent, type BirdState } from './flight';
import { bodyBehind, headHeight, SEAT_BEHIND } from './people';
import { countPeck } from './score';
import { mapSolids, NEAR_REACH, type SolidsNear } from './solid-map';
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
export const SWOOP_RANGE = 20;
/** Largest angle to the side of the heading at which a swoop starts. */
const SWOOP_ANGLE = 0.9;
/**
 * Somebody is marked when a swoop would reach them now, and also if the player pressed only this much later, in seconds.
 * They stay marked as long as a swoop would still reach them.
 */
const REACTION_TIME = 0.4;
/** Most people who are tried out in one step to mark a new one, the best first. */
const MAX_TRIALS = 3;
/** Length of the steps of a trial, in seconds. The same as in the game, so that the trial comes out the same. */
const TRIAL_STEP = 1 / 60;
/** A trial keeps this much room to walls, in metres, and time at the end, because people do not always walk straight on. */
const TRIAL_ROOM = 0.2;
const TRIAL_TIME = 0.1;
/** After the peck the bird must fly clear of walls for this long, in seconds, even if the player does nothing. */
const EXIT_TIME = 1;
/** In a trial the way back begins this late, in seconds, which leaves room for a short turn by the player. */
const EXIT_DELAY = 0.06;

/** On the way back after a swoop the bird looks this far ahead, in seconds, with this much room, in metres. */
const CLEAR_TIME = 2.5;
const CLEAR_ROOM = 0.3;
/** It looks in parts of this length, in metres, each among the solids near its start. */
const CLEAR_PART = NEAR_REACH - 1;
/** If its old heading leads into a wall, it tries others in these steps, and so many to each side. */
const HEADING_STEP = 0.1;
const HEADINGS = 8;
/** The help ends this close to the heading, in radians and radians per second. */
const ON_COURSE = 0.05;
/** It also ends this long after the peck, in seconds. */
export const HELP_TIME = 2;
/** Help against the player's turn fades with the size of that turn, and is gone at this much of the full turn. */
const FREE_TURN = 0.5;

/**
 * As long as it may help, the bird also turns past trunks and lamps that it would hit within this time, in seconds,
 * with the player's own turn changed by as little as possible, in these steps.
 */
const DODGE_TIME = 0.5;
const DODGE_STEP = 0.25;
/** It keeps this much room to them, in metres. */
const DODGE_ROOM = 0.1;

/** The bird aims this far above the top of the head, so that it skims the hair instead of flying through the face. */
const ABOVE_HEAD = 0.1;
/** The beak reaches the head from this far, measured from the middle of the bird. */
const PECK_REACH = 0.7;

/** A walking bird pecks anybody whose middle is this close ahead. */
export const WALK_REACH = 0.9;
const WALK_ANGLE = 0.9;
/**
 * A bird higher than this stands on a roof or a lamp, far above everybody. Lower ones may stand on a bench or a bin. One
 * below the street floats on a river, far below everybody.
 */
const STREET_HEIGHT = 1;

/** Turning speed per radian off the course, and how far the nose leads the wanted pitch, which it follows slowly. */
const TURN_GAIN = 4;
const PITCH_LEAD = 1;
/** Somebody straight ahead is preferred to somebody this much closer per radian to the side, in metres. */
const METRES_PER_RADIAN = 10;

/** What is solid around a bird that attacks. */
export interface AttackSolids {
  readonly near: SolidsNear;
  /** A little larger than they are, for the trials. */
  readonly roomy: SolidsNear;
  /** Trunks and lamps, also a little larger, for turning past them, and the water as the ground. */
  readonly posts: SolidsNear;
}

/** Water stays as it is, because it is the ground and nothing to keep away from. */
const widen = (solids: readonly Building[], room: number): Building[] =>
  solids.map((solid) => solid.water ? solid : ({ ...solid, width: solid.width + 2 * room, depth: solid.depth + 2 * room }));

export const mapForAttack = (solids: readonly Building[]): AttackSolids => ({
  near: mapSolids(solids),
  roomy: mapSolids(widen(solids, TRIAL_ROOM)),
  posts: mapSolids(widen(solids.filter(({ post, water }) => post || water), DODGE_ROOM)),
});

export const createAttack = (): Attack => ({ phase: 'idle', age: 0, cooldown: 0, target: -1, returnYaw: null, helpFor: 0 });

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

function peck({ attack, score }: Player, person: Person, owner: number): void {
  person.reaction = 'startled';
  person.reactionAge = 0;
  person.peckSafeFor = PECK_SAFE_TIME;
  person.provokedBy = owner;
  countPeck(score);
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

/** Looks at where the person's head will be after walking on for this long. */
function look({ x, y, z, yaw }: BirdState, person: Person, seconds = 0): void {
  const walk = person.speed * seconds - bodyBehind(person);
  const dx = person.x + Math.sin(person.yaw) * walk - x;
  const dz = person.z - Math.cos(person.yaw) * walk - z;
  const sine = Math.sin(yaw);
  const cosine = Math.cos(yaw);
  view.ahead = dx * sine - dz * cosine;
  view.aside = dx * cosine + dz * sine;
  view.above = headHeight(person) + ABOVE_HEAD - y;
}

const turnBy = (angle: number) => clamp((angle * TURN_GAIN) / MAX_TURN_RATE, -1, 1);

/** What steers a swooping bird at the place where the person will be, `seconds` from now. */
function swoopAt(bird: BirdState, person: Person, seconds: number): BirdIntent {
  look(bird, person, seconds);
  const distance = Math.hypot(view.ahead, view.aside, view.above);
  look(bird, person, seconds + distance / Math.max(bird.speed, 1));
  const pitch = Math.atan2(view.above, Math.hypot(view.ahead, view.aside));
  return {
    turn: turnBy(Math.atan2(view.aside, view.ahead)),
    climb: clamp((pitch + (pitch - bird.pitch) * PITCH_LEAD) / MAX_PITCH, -1, 1),
    takeOff: false,
    swoops: true,
  };
}

/** Whether the bird can fly straight on at this heading and height without touching anything. */
function isWayClear({ x, y, z }: BirdState, yaw: number, distance: number, solids: SolidsNear): boolean {
  const sine = Math.sin(yaw);
  const cosine = Math.cos(yaw);
  for (let from = 0; from < distance; from += CLEAR_PART) {
    const to = Math.min(distance, from + CLEAR_PART);
    const startX = x + sine * from;
    const startZ = z - cosine * from;
    const near = solids(startX, startZ);
    if (!isPathFree(startX, y, startZ, x + sine * to, y, z - cosine * to, CLEAR_ROOM, near)) return false;
  }
  return true;
}

/** The heading closest to the one from before the swoop that leads along the street and not into a wall. */
function findWayBack(bird: BirdState, returnYaw: number, solids: SolidsNear): number {
  const distance = bird.speed * CLEAR_TIME;
  for (let i = 0; i <= 2 * HEADINGS; i++) {
    // The old heading itself, then ever further to both sides.
    const yaw = returnYaw + Math.ceil(i / 2) * HEADING_STEP * (i % 2 ? 1 : -1);
    if (isWayClear(bird, yaw, distance, solids)) return yaw;
  }
  return returnYaw;
}

/**
 * Flies a swoop and the way back ahead of time, hands off and with people walking straight on. `delay` is the time until
 * the press, `oldYaw` the heading that the bird is still on its way back to, or null.
 */
function wouldReach(
  bird: BirdState,
  oldYaw: number | null,
  person: Person,
  delay: number,
  solids: SolidsNear,
): boolean {
  let now = bird;
  let time = 0;
  const coast: BirdIntent = { turn: bird.turnRate / MAX_TURN_RATE, climb: bird.pitch / MAX_PITCH, takeOff: false };
  for (; time < delay; time += TRIAL_STEP) now = stepBird(now, coast, TRIAL_STEP, solids(now.x, now.z));
  const returnYaw = oldYaw ?? now.yaw;
  const timeout = time + SWOOP_TIME - TRIAL_TIME;
  for (; ; time += TRIAL_STEP) {
    if (!isAirborne(now.mode) || time > timeout) return false;
    look(now, person, time);
    if (Math.hypot(view.ahead, view.aside, view.above) <= PECK_REACH) break;
    if (view.ahead <= 0) return false;
    now = stepBird(now, swoopAt(now, person, time), TRIAL_STEP, solids(now.x, now.z));
  }
  now = { ...now, holdsDown: true };
  const pecked = time;
  for (; time < pecked + EXIT_TIME; time += TRIAL_STEP) {
    const isLate = time < pecked + EXIT_DELAY;
    const turn = isLate ? 0 : turnBy(findWayBack(now, returnYaw, solids) - now.yaw);
    now = stepBird(now, { turn, climb: 0, takeOff: false }, TRIAL_STEP, solids(now.x, now.z));
    if (now.mode === 'falling') return false;
  }
  return true;
}

/** How good a target the person just looked at is, in metres; less is better. Infinity is out of reach. */
function rate(mode: BirdState['mode']): number {
  const { ahead, aside, above } = view;
  if (ahead <= 0) return Infinity;
  const flat = Math.sqrt(ahead * ahead + aside * aside);
  const angle = Math.atan2(Math.abs(aside), ahead);
  if (mode === 'walking') return flat <= WALK_REACH && angle <= WALK_ANGLE ? flat : Infinity;
  const distance = Math.sqrt(flat * flat + above * above);
  if (distance > SWOOP_RANGE || angle > SWOOP_ANGLE) return Infinity;
  if (Math.abs(above) > PECK_REACH + flat * Math.tan(MAX_PITCH)) return Infinity;
  return distance + angle * METRES_PER_RADIAN;
}

/** Id of the person that an attack would reach now, or -1. */
function chooseTarget(
  { people }: StreetLife,
  bird: BirdState,
  { target: current, returnYaw }: Attack,
  { near, roomy }: AttackSolids,
): number {
  const isWalking = bird.mode === 'walking';
  if (!canAttack(bird) || (isWalking && (bird.y > STREET_HEIGHT || bird.y < 0))) return -1;
  // Measured to the feet; `ratingOf` measures exactly.
  const reach = (isWalking ? WALK_REACH : SWOOP_RANGE) + SEAT_BEHIND;
  const ratingOf = (person: Person) => {
    look(bird, person);
    return rate(bird.mode);
  };
  const canReach = (person: Person, delay: number, solids = roomy) => {
    // To the feet, because the body of somebody who sits is above the bench.
    if (isWalking) return isPathFree(bird.x, bird.y, bird.z, person.x, bird.y, person.z, 0, near(bird.x, bird.z));
    return wouldReach(bird, returnYaw, person, delay, solids);
  };

  const marked = people[current];
  // The marker does not jump between people, so that a press reaches the one whom the player saw. Less room to solids
  // is enough than before the mark, or it would blink when a post passes close to the way.
  if (marked && isPeckable(marked) && ratingOf(marked) < Infinity && canReach(marked, 0, near)) return current;
  // The best first, and then the next best if the bird cannot reach them.
  let tried = -Infinity;
  for (let trial = 0; trial < MAX_TRIALS; trial++) {
    let chosen: Person | null = null;
    let best = Infinity;
    for (let i = 0; i < people.length; i++) {
      const person = people[i]!;
      if (Math.abs(person.x - bird.x) > reach || Math.abs(person.z - bird.z) > reach) continue;
      if (!isPeckable(person)) continue;
      const rating = ratingOf(person);
      if (rating >= best || rating <= tried) continue;
      chosen = person;
      best = rating;
    }
    if (!chosen) break;
    if (canReach(chosen, 0) && (isWalking || canReach(chosen, REACTION_TIME))) return chosen.id;
    tried = best;
  }
  return -1;
}

/**
 * Attacks the marked person: a flying or landing bird begins a swoop, a walking one pecks at once. Without a target the
 * beak only snaps. A press during an attack, soon after the last one, in a fall or in a take-off is lost.
 */
export function startAttack(life: StreetLife, players: readonly Player[], owner: number): void {
  const player = players[owner]!;
  const { attack, bird } = player;
  if (attack.phase !== 'idle' || attack.cooldown > 0 || !canAttack(bird)) return;
  attack.cooldown = ATTACK_COOLDOWN;
  const person = findTarget(life, attack);
  if (!person) enter(attack, 'peck', -1);
  else if (bird.mode === 'walking') peck(player, person, owner);
  else {
    enter(attack, 'swoop', person.id);
    // A bird still on its way back keeps the heading from before the last swoop.
    attack.returnYaw ??= bird.yaw;
  }
}

/** Whether the bird gets past the posts if the player goes on like this. */
function passesPosts(bird: BirdState, intent: BirdIntent, posts: readonly Building[]): boolean {
  let now = bird;
  for (let time = 0; time < DODGE_TIME; time += TRIAL_STEP) {
    now = stepBird(now, intent, TRIAL_STEP, posts);
    if (now.mode === 'falling') return false;
  }
  return true;
}

const isPost = ({ post }: Building) => post;

/** The same intent, or one with the nearest turn that gets past the posts, if there is any. */
function dodgePosts(bird: BirdState, intent: BirdIntent, posts: readonly Building[]): BirdIntent {
  if (!posts.some(isPost) || passesPosts(bird, intent, posts)) return intent;
  for (let change = DODGE_STEP; change <= 2; change += DODGE_STEP) {
    for (let side = -1; side <= 1; side += 2) {
      const turn = intent.turn + side * change;
      if (Math.abs(turn) > 1) continue;
      const dodging = { ...intent, turn };
      if (passesPosts(bird, dodging, posts)) return dodging;
    }
  }
  return intent;
}

/**
 * After a swoop the bird turns back along the street by itself, until it flies clear. Against
 * the player's turn the help fades, in the same direction the stronger of the two counts. It comes back when they let go.
 */
function steerBack(
  { attack, bird }: Player,
  returnYaw: number,
  intent: BirdIntent,
  solids: SolidsNear,
  dt: number,
): BirdIntent {
  if (attack.helpFor === 0 || !isAirborne(bird.mode)) {
    attack.returnYaw = null;
    return intent;
  }
  const share = Math.max(0, 1 - Math.abs(intent.turn) / FREE_TURN);
  // A turn away from the old heading, or past it, takes it along.
  const isAway = intent.turn * (returnYaw - bird.yaw) < 0;
  const wanted = isAway ? returnYaw + intent.turn * (1 - share) * MAX_TURN_RATE * dt : returnYaw;
  const course = findWayBack(bird, wanted, solids) - bird.yaw;
  const isBack = share === 1 && Math.abs(course) < ON_COURSE && Math.abs(bird.turnRate) < ON_COURSE;
  attack.returnYaw = isBack ? null : wanted;
  const help = turnBy(course);
  // Help in the direction of the player's turn can only make it stronger.
  if (help * intent.turn > 0) return Math.abs(help) > Math.abs(intent.turn) ? { ...intent, turn: help } : intent;
  return { ...intent, turn: intent.turn + help * share };
}

/** The player's own intent, or during a swoop the one that steers to the target and after it the one that helps back. */
export function steerAttack(
  life: StreetLife,
  player: Player,
  intent: BirdIntent,
  { near, posts }: AttackSolids,
  dt: number,
): BirdIntent {
  const { attack, bird } = player;
  if (attack.phase === 'swoop') {
    const person = findTarget(life, attack);
    return person ? swoopAt(bird, person, 0) : intent;
  }
  const steered = attack.returnYaw === null ? intent : steerBack(player, attack.returnYaw, intent, near, dt);
  return attack.helpFor > 0 && isAirborne(bird.mode) ? dodgePosts(bird, steered, posts(bird.x, bird.z)) : steered;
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
    if (Math.hypot(view.ahead, view.aside, view.above) <= PECK_REACH) peck(player, person, owner);
    else if (view.ahead > 0 && attack.age < SWOOP_TIME) return;
  }
  if (attack.phase === 'swoop') enter(attack, 'peck', -1);
  attack.helpFor = HELP_TIME;
  // Down that was held all the time is not a wish to land here.
  player.bird = { ...bird, holdsDown: true };
}

/** Pecks, ends a swoop or a peck, and marks the next target. Call after the birds and the people have moved. */
export function stepAttack(
  life: StreetLife,
  players: readonly Player[],
  owner: number,
  solids: AttackSolids,
  dt: number,
): void {
  const player = players[owner]!;
  const { attack } = player;
  attack.cooldown = Math.max(0, attack.cooldown - dt);
  attack.helpFor = Math.max(0, attack.helpFor - dt);
  attack.age += dt;
  if (attack.phase === 'swoop') stepSwoop(life, player, owner);
  else if (attack.phase === 'peck' && attack.age >= PECK_DURATION) enter(attack, 'idle', -1);
  if (attack.phase !== 'idle') return;
  attack.target = attack.cooldown > 0 ? -1 : chooseTarget(life, player.bird, attack, solids);
}
