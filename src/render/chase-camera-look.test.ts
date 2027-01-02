import { describe, expect, it } from 'vitest';
import { stepBird } from '../sim/bird';
import type { Building } from '../sim/city';
import { groundHeight } from '../sim/collision';
import { BIRD_RADIUS, STAND_HEIGHT, START, type BirdMode, type BirdState } from '../sim/flight';
import { BROAD_SOLIDS, solidsNear } from '../sim/solids';
import { createChaseCamera, LOOK_FULL_ANGLE, LOOK_MIN_DISTANCE, MAX_SHIFT_SPEED, type ChasePose } from './chase-camera';
import { createLookAround, type LookAngles } from './look-around';

const FRAME = 1 / 60;
/** A quarter of a second: the longest time a corner may hide the bird. */
const MAX_HIDDEN_FRAMES = 15;
/** The corners of the near plane reach this far on a 32:9 screen. */
const NEAR_PLANE_REACH = 0.08;
const LOWEST = 0.1;
const DEGREE = Math.PI / 180;
/** Limits of the view angle. */
const HIGHEST_VIEW = -50 * DEGREE;
const LOWEST_VIEW = 10 * DEGREE;

const TOWER: Building = { x: 0, z: 0, width: 16, depth: 16, height: 30 };
const TOUCHING = 8 + BIRD_RADIUS;

const flying = (x: number, y: number, z: number, yaw = 0): BirdState => ({ ...START, x, y, z, yaw });
const standing = (x: number, y: number, z: number, yaw = 0): BirdState => ({ ...flying(x, y, z, yaw), mode: 'walking', speed: 0 });
const distance = ({ position }: ChasePose, bird: BirdState) =>
  Math.hypot(position.x - bird.x, position.y - bird.y, position.z - bird.z);

/** Free space between a point and the nearest face; negative inside. */
const gapTo = ({ x, z, width, depth, height, base = -Infinity }: Building, point: ChasePose['position']) =>
  Math.max(Math.abs(point.x - x) - width / 2, Math.abs(point.z - z) - depth / 2, point.y - height, base - point.y);

/** True when the line from the bird to the camera passes through the building. */
function blocked({ position }: ChasePose, bird: BirdState, { x, z, width, depth, height, base = -Infinity }: Building): boolean {
  let enter = 0;
  let leave = 1;
  for (const [from, to, min, max] of [
    [bird.x, position.x, x - width / 2, x + width / 2],
    [bird.y, position.y, base, height],
    [bird.z, position.z, z - depth / 2, z + depth / 2],
  ] as const) {
    if (from === to) {
      if (from <= min || from >= max) return false;
      continue;
    }
    const a = (min - from) / (to - from);
    const b = (max - from) / (to - from);
    enter = Math.max(enter, Math.min(a, b));
    leave = Math.min(leave, Math.max(a, b));
  }
  return leave - enter > 1e-6;
}

const nearestAllowed = ({ yaw, pitch }: LookAngles) =>
  LOOK_MIN_DISTANCE * Math.min(1, Math.hypot(yaw, pitch) / LOOK_FULL_ANGLE);

/** From the middle of the picture to the bird, in radians. */
function offCentre({ position, target }: ChasePose, bird: BirdState): number {
  const view = [target.x - position.x, target.y - position.y, target.z - position.z] as const;
  const line = [bird.x - position.x, bird.y - position.y, bird.z - position.z] as const;
  const cosine = (view[0] * line[0] + view[1] * line[1] + view[2] * line[2]) / (Math.hypot(...view) * Math.hypot(...line));
  return Math.acos(Math.min(cosine, 1));
}

/** Reports the first thing that is wrong with a picture, and counts the frames in which the bird is hidden. */
function createJudge(solids: readonly Building[]) {
  const water = solids.filter((solid) => solid.water);
  const walls = solids.filter((solid) => !solid.water);
  let hidden = 0;
  return (pose: ChasePose, bird: BirdState, look: LookAngles): string | null => {
    const { position } = pose;
    const above = position.y - groundHeight(position.x, position.z, water);
    if (above < LOWEST) return `${above} m above the ground`;
    if (distance(pose, bird) < nearestAllowed(look) - 1e-9) return `${distance(pose, bird)} m from the bird`;
    // Half of the vertical field of view is 32.5 degrees.
    if (offCentre(pose, bird) > 32 * DEGREE) return `${offCentre(pose, bird) / DEGREE} degrees off the centre`;
    let isHidden = false;
    for (const solid of walls) {
      if (Math.abs(solid.x - bird.x) > 12 || Math.abs(solid.z - bird.z) > 12) continue;
      if (gapTo(solid, position) <= NEAR_PLANE_REACH) return `${gapTo(solid, position)} m from a building`;
      isHidden ||= blocked(pose, bird, solid);
    }
    hidden = isHidden ? hidden + 1 : 0;
    return hidden > MAX_HIDDEN_FRAMES ? 'the bird is hidden for too long' : null;
  };
}

describe('looking around with the chase camera', () => {
  const settled = (bird: BirdState, look?: LookAngles) => createChaseCamera([])(bird, 0, look);

  it('is the usual view at angle 0', () => {
    for (const bird of [flying(3, 20, 5, 0.7), standing(3, STAND_HEIGHT, 5, 0.7)]) {
      expect(settled(bird, { yaw: 0, pitch: 0 })).toEqual(settled(bird));
    }
  });

  it('turns right around the bird: on its left side first, then in front of it', () => {
    const bird = flying(0, 20, 0);
    const right = settled(bird, { yaw: Math.PI / 2, pitch: 0 });
    expect(right.position.x).toBeCloseTo(-1.3);
    expect(right.position.z).toBeCloseTo(0);
    expect(right.target.x).toBeGreaterThan(0);
    const front = settled(bird, { yaw: Math.PI, pitch: 0 });
    expect(front.position.z).toBeCloseTo(-1.3);
    expect(front.position.y).toBeCloseTo(20.45);
    expect(front.target.z).toBeGreaterThan(0);
  });

  it.each([
    ['flying', flying(0, 20, 0)],
    ['standing', standing(0, 20, 0)],
  ])('looks up from below and down from above at the same distance, %s', (_mode, bird) => {
    const usual = settled(bird);
    const up = settled(bird, { yaw: 0, pitch: LOWEST_VIEW });
    const down = settled(bird, { yaw: 0, pitch: HIGHEST_VIEW });
    expect(up.position.y).toBeLessThan(usual.position.y);
    expect(up.position.y).toBeGreaterThan(bird.y);
    expect(down.position.y).toBeGreaterThan(usual.position.y + 0.3);
    for (const pose of [up, down]) expect(distance(pose, bird)).toBeCloseTo(distance(usual, bird), 9);
  });

  it('shows the front of a bird with its back to a wall at the full distance', () => {
    const bird = standing(TOUCHING, STAND_HEIGHT, 0, Math.PI / 2);
    const front = createChaseCamera([TOWER])(bird, 0, { yaw: Math.PI, pitch: 0 });
    expect(front.position.x - bird.x).toBeCloseTo(0.62);
  });

  it('stays out of the bird and the wall when it looks from the front at a bird that faces a wall', () => {
    for (const bird of [standing(TOUCHING, STAND_HEIGHT, 0, -Math.PI / 2), flying(TOUCHING, 20, 0, -Math.PI / 2)]) {
      const look = { yaw: Math.PI, pitch: 0 };
      const pose = createChaseCamera([TOWER])(bird, 0, look);
      expect(createJudge([TOWER])(pose, bird, look)).toBeNull();
      expect(blocked(pose, bird, TOWER)).toBe(false);
    }
  });

  it('can be turned all the way around the bird in tight places', () => {
    const across: Building = { ...TOWER, x: 16.6 };
    const chimney: Building = { x: 7, z: 0, width: 1, depth: 1, height: 31.5 };
    const roof = TOWER.height + STAND_HEIGHT;
    const places: [string, BirdState, Building[]][] = [
      ['beside a wall', flying(TOUCHING, 20, 0), [TOWER]],
      ['at a corner', standing(TOUCHING, STAND_HEIGHT, 7.9), [TOWER]],
      ['in an alley', standing(8.3, STAND_HEIGHT, 0), [TOWER, across]],
      ['on the edge of a roof', standing(7.9, roof, 3), [TOWER]],
      ['beside a chimney', standing(6.5 - BIRD_RADIUS, roof, 0), [TOWER, chimney]],
    ];
    for (const [place, bird, solids] of places) {
      for (const speed of [0.5, 2.5, 4.5, -4.5]) {
        for (const pitch of [HIGHEST_VIEW, 0, LOWEST_VIEW]) {
          const follow = createChaseCamera(solids);
          const judge = createJudge(solids);
          for (let angle = 0; angle < 4 * Math.PI; angle += Math.abs(speed) * FRAME) {
            const yaw = Math.sign(speed) * (((angle + Math.PI) % (2 * Math.PI)) - Math.PI);
            const look = { yaw, pitch };
            const problem = judge(follow(bird, FRAME, look), bird, look);
            if (problem) expect.fail(`${place}, ${speed} rad/s, pitch ${pitch}, angle ${angle}: ${problem}`);
          }
        }
      }
    }
  });

  /** Flies, falls and walks through the city for 40 s while the player looks around at random. */
  function travel(seed: number) {
    const modes = new Set<BirdMode>();
    let front = 0;
    /** The furthest the camera moved around the bird in a frame. */
    let furthestShift = 0;
    let before: [number, number, number] | undefined;
    let state = seed;
    const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
    const follow = createChaseCamera(BROAD_SOLIDS);
    const lookAround = createLookAround();
    const judge = createJudge(BROAD_SOLIDS);
    let bird: BirdState = START;
    let intent = { turn: 0, climb: 0, takeOff: false };
    let stick = { yaw: 0, pitch: 0, active: false };
    for (let step = 0; step < 60 * 40; step++) {
      if (step % 25 === 0) {
        const climb = bird.y > 22 ? -1 : Math.round(random() * 2 - 1);
        intent = { turn: Math.round(random() * 2 - 1), climb, takeOff: random() < 0.15 };
        if (Math.hypot(bird.x, bird.z) > 120) intent.turn = Math.sign(Math.sin(Math.atan2(-bird.x, bird.z) - bird.yaw));
      }
      // Long turns of the stick, quick flicks of the mouse, and pauses in which the view returns.
      if (step % 70 === 0) {
        const active = random() < 0.7;
        const turn = (most: number) => (active ? (random() * 2 - 1) * most * FRAME : 0);
        stick = { yaw: turn(6), pitch: turn(2), active };
      }
      const flick = stick.active && random() < 0.01 ? random() * 6 - 3 : 0;
      bird = stepBird(bird, intent, FRAME, solidsNear(bird.x, bird.z));
      modes.add(bird.mode);
      const look = lookAround({ ...stick, yaw: stick.yaw + flick }, bird, FRAME);
      if (Math.abs(look.yaw) > 2.6) front++;
      const pose = follow(bird, FRAME, look);
      const around: [number, number, number] = [
        pose.position.x - bird.x,
        pose.position.y - bird.y,
        pose.position.z - bird.z,
      ];
      if (before) furthestShift = Math.max(furthestShift, Math.hypot(...around.map((value, axis) => value - before![axis]!)));
      before = around;
      const problem = judge(pose, bird, look);
      if (problem) return { modes, front, furthestShift, problem: `step ${step}, ${bird.mode}: ${problem}` };
    }
    return { modes, front, furthestShift, problem: null };
  }

  it('keeps its rules in long trips with random looking', () => {
    const modes = new Set<BirdMode>();
    let front = 0;
    for (const seed of [1, 2, 3, 4]) {
      const trip = travel(seed);
      expect(trip.problem, `seed ${seed}`).toBeNull();
      trip.modes.forEach((mode) => modes.add(mode));
      front += trip.front;
    }
    expect(modes.size).toBe(5);
    expect(front).toBeGreaterThan(500);
  });

  it('cuts to a clear place when the camera got stuck behind a house', () => {
    // Found among 1700 trips: without the cut, a house hides the bird for too long in each of these.
    const shifts = [275, 714, 969, 1010, 1036].map((seed) => {
      const trip = travel(seed);
      expect(trip.problem, `seed ${seed}`).toBeNull();
      return trip.furthestShift;
    });
    // A change of the city or the flight can move the trips away from such places. Then look for other seeds.
    expect(Math.min(...shifts), 'no trip needs the cut any more').toBeGreaterThan(4 * MAX_SHIFT_SPEED * FRAME);
  });
});
