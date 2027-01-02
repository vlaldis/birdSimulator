import { describe, expect, it } from 'vitest';
import { stepBird } from '../sim/bird';
import type { Building } from '../sim/city';
import { groundHeight } from '../sim/collision';
import { BIRD_RADIUS, blendBird, STAND_HEIGHT, START, type BirdMode, type BirdState } from '../sim/flight';
import { BROAD_SOLIDS, solidsNear } from '../sim/solids';
import { CAMERA_MARGIN, createChaseCamera, MAX_SHIFT_SPEED, type ChasePose } from './chase-camera';

const FRAME = 1 / 60;
const TOWER: Building = { x: 0, z: 0, width: 16, depth: 16, height: 30 };
/** Bird radius: the closest its centre gets to a wall. */
const TOUCHING = 8 + BIRD_RADIUS;

/** A quarter of a second: the longest time a corner may hide the bird. */
const MAX_HIDDEN_FRAMES = 15;

const birdAt = (x: number, y: number, z: number, yaw = 0): BirdState => ({ ...START, x, y, z, yaw });
const walkerAt = (x: number, y: number, z: number, yaw = 0): BirdState => ({ ...birdAt(x, y, z, yaw), mode: 'walking', speed: 0 });
/** The corners of the near plane reach this far on a 32:9 screen. */
const NEAR_PLANE_REACH = 0.08;
const distance = ({ position }: ChasePose, bird: BirdState) =>
  Math.hypot(position.x - bird.x, position.y - bird.y, position.z - bird.z);

/** True when some point between the bird and the camera is inside the building. */
function blocked({ position }: ChasePose, bird: BirdState, { x, z, width, depth, height, base = -Infinity }: Building): boolean {
  return Array.from({ length: 101 }, (_, i) => i / 100).some(
    (t) =>
      Math.abs(bird.x + (position.x - bird.x) * t - x) < width / 2 &&
      Math.abs(bird.z + (position.z - bird.z) * t - z) < depth / 2 &&
      bird.y + (position.y - bird.y) * t < height &&
      bird.y + (position.y - bird.y) * t > base,
  );
}

/** Free space between a point outside the building and its nearest face. */
const gapTo = ({ x, z, width, depth, height, base = -Infinity }: Building, point: ChasePose['position']) =>
  Math.max(Math.abs(point.x - x) - width / 2, Math.abs(point.z - z) - depth / 2, point.y - height, base - point.y);

const WATER = BROAD_SOLIDS.filter(({ water }) => water);
const WALLS = BROAD_SOLIDS.filter(({ water }) => !water);

describe('createChaseCamera', () => {
  it('starts 1.3 m behind and 0.45 m above the bird', () => {
    const { position } = createChaseCamera([])(birdAt(5, 20, 5, Math.PI / 2), 0);
    expect(position.x).toBeCloseTo(3.7);
    expect(position.y).toBeCloseTo(20.45);
    expect(position.z).toBeCloseTo(5);
  });

  it('follows a turn and a climb with a lag, then catches up', () => {
    const follow = createChaseCamera([]);
    follow(birdAt(0, 20, 0), FRAME);
    const turning = birdAt(0, 20.2, 0, 0.1);
    const first = { ...follow(turning, FRAME).position };
    expect(first.x).toBeGreaterThan(-0.05);
    expect(first.y).toBeLessThan(20.6);
    const turned = birdAt(0, 25, 0, Math.PI / 2);
    for (let i = 0; i < 120; i++) follow(turned, FRAME);
    const { position } = follow(turned, FRAME);
    expect(position.x).toBeCloseTo(-1.3, 1);
    expect(position.y).toBeCloseTo(25.45, 1);
  });

  it('follows equally fast at any frame rate', () => {
    const after = (frames: number) => {
      const follow = createChaseCamera([]);
      follow(birdAt(0, 20, 0), 0);
      const turned = birdAt(0, 25, 0, 1);
      for (let i = 1; i < frames; i++) follow(turned, 0.5 / frames);
      return { ...follow(turned, 0.5 / frames).position };
    };
    const slow = after(15);
    const fast = after(72);
    expect(slow.x).toBeCloseTo(fast.x);
    expect(slow.y).toBeCloseTo(fast.y);
    expect(slow.z).toBeCloseTo(fast.z);
  });

  it('ignores buildings that do not block the view', () => {
    const bird = birdAt(TOUCHING, 10, 0);
    expect(createChaseCamera([TOWER])(bird, 0).position).toEqual(createChaseCamera([])(bird, 0).position);
  });

  it('stays outside when it starts beside a wall, flying away from it', () => {
    const bird = birdAt(TOUCHING, 10, 0, Math.PI / 2);
    const pose = createChaseCamera([TOWER])(bird, 0);
    expect(pose.position.x).toBeCloseTo(8 + CAMERA_MARGIN);
    expect(blocked(pose, bird, TOWER)).toBe(false);
    expect(distance(pose, bird)).toBeGreaterThan(0.4);
  });

  it('stops at a wall and eases back out', () => {
    const follow = createChaseCamera([TOWER]);
    for (let x = 12; x > TOUCHING; x -= 0.2) {
      expect(follow(birdAt(x, 10, 0, Math.PI / 2), FRAME).position.x).toBeGreaterThan(8 + CAMERA_MARGIN - 1e-3);
    }
    const near = birdAt(TOUCHING, 10, 0, Math.PI / 2);
    expect(follow(near, FRAME).position.x).toBeCloseTo(8 + CAMERA_MARGIN);

    const clear = birdAt(12, 10, 0, Math.PI / 2);
    expect(distance(follow(clear, FRAME), clear)).toBeLessThan(1.1);
    for (let i = 0; i < 180; i++) follow(clear, FRAME);
    expect(distance(follow(clear, FRAME), clear)).toBeCloseTo(Math.hypot(1.3, 0.45), 1);
  });

  it('keeps the bird in view when it drops over the edge of a roof', () => {
    const bird = birdAt(8.5, 29.5, 0, Math.PI / 2);
    expect(blocked(createChaseCamera([])(bird, 0), bird, TOWER)).toBe(true);
    expect(blocked(createChaseCamera([TOWER])(bird, 0), bird, TOWER)).toBe(false);
  });

  it('stays outside and gets the bird back in view quickly while circling a building closely', () => {
    const buildings = [TOWER, { ...TOWER, x: 26 }, { ...TOWER, z: 26 }, { ...TOWER, x: 26, z: 26 }];
    const follow = createChaseCamera(buildings);
    let hidden = 0;
    for (let i = 0; i < 3000; i++) {
      const angle = i / 90;
      // A square path with a changing height and heading, touching the walls of the tower.
      const reach = TOUCHING / Math.max(Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle)));
      const bird = birdAt(reach * Math.cos(angle), 16 + 14 * Math.sin(i / 200), reach * Math.sin(angle), i / 37);
      const pose = follow(bird, FRAME);
      for (const building of buildings) expect(gapTo(building, pose.position)).toBeGreaterThan(0.08);
      // The camera takes a few frames to move around a corner instead of jumping there.
      hidden = buildings.some((building) => blocked(pose, bird, building)) ? hidden + 1 : 0;
      expect(hidden).toBeLessThanOrEqual(MAX_HIDDEN_FRAMES);
    }
  });

  it('comes closer to a walking bird and moves away again when it flies', () => {
    const follow = createChaseCamera([]);
    const flying = birdAt(0, 20, 0);
    const walking = walkerAt(0, 20, 0);
    const far = distance(follow(flying, FRAME), flying);
    let last = far;
    for (let i = 0; i < 180; i++) {
      const now = distance(follow(walking, FRAME), walking);
      expect(now).toBeLessThanOrEqual(last + 1e-9);
      expect(last - now).toBeLessThan(0.05);
      last = now;
    }
    expect(last).toBeLessThan(far * 0.6);
    for (let i = 0; i < 180; i++) follow(flying, FRAME);
    expect(distance(follow(flying, FRAME), flying)).toBeCloseTo(far, 2);
  });

  it('stays above the street and outside the walls around a bird on the ground', () => {
    for (let yaw = -Math.PI; yaw <= Math.PI; yaw += 0.1) {
      const bird = walkerAt(TOUCHING, STAND_HEIGHT, 0, yaw);
      const pose = createChaseCamera([TOWER])(bird, 0);
      expect(pose.position.y).toBeGreaterThanOrEqual(0.1);
      expect(gapTo(TOWER, pose.position)).toBeGreaterThan(NEAR_PLANE_REACH);
      expect(blocked(pose, bird, TOWER)).toBe(false);
    }
  });

  it('stays above the roof and outside a chimney next to a bird on the roof', () => {
    const chimney: Building = { x: 7, z: 0, width: 1, depth: 1, height: 31.5 };
    const buildings = [TOWER, chimney];
    const y = TOWER.height + STAND_HEIGHT;
    // With the back to the chimney, in the gap between the chimney and the edge of the roof, and beside both.
    for (const [x, z] of [[6.5 - BIRD_RADIUS, 0], [7.75, 0], [7, 0.5 + BIRD_RADIUS]] as const) {
      for (let yaw = -Math.PI; yaw <= Math.PI; yaw += 0.1) {
        const bird = walkerAt(x, y, z, yaw);
        const pose = createChaseCamera(buildings)(bird, 0);
        for (const building of buildings) {
          expect(gapTo(building, pose.position)).toBeGreaterThan(NEAR_PLANE_REACH);
          expect(blocked(pose, bird, building)).toBe(false);
        }
      }
    }
  });

  it('moves smoothly, keeps the bird in the picture and stays outside in long trips through the city', () => {
    let closest = Infinity;
    let widestAngle = 0;
    let furthestShift = 0;
    let furthestOwnShift = 0;
    let lowest = Infinity;
    const modes = new Set<BirdMode>();
    for (let seed = 1; seed <= 15; seed++) {
      let state = seed;
      const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
      const follow = createChaseCamera(BROAD_SOLIDS);
      const drawn = { ...START };
      let bird: BirdState = START;
      let intent = { turn: 0, climb: 0, takeOff: false };
      let before: { bird: BirdState; position: ChasePose['position'] } | undefined;
      for (let step = 0; step < 60 * 60; step++) {
        // Often full deflection, held for a different time in each flight, below the roofs and inside the city.
        if (step % (15 + seed) === 0) {
          intent = { turn: Math.round(random() * 2 - 1), takeOff: random() < 0.3, climb: bird.y > 22 ? -1 : Math.round(random() * 2 - 1) };
          const home = Math.atan2(-bird.x, bird.z) - bird.yaw;
          if (Math.hypot(bird.x, bird.z) > 120) intent.turn = Math.sign(Math.sin(home));
        }
        const next = stepBird(bird, intent, FRAME, solidsNear(bird.x, bird.z));
        modes.add(next.mode);
        const pose = follow(blendBird(bird, next, random(), drawn), FRAME);
        bird = next;

        const { position, target } = pose;
        if (before) {
          // Relative to the bird: a wall may hold the camera while the bird flies on, the rest is its own movement.
          const { bird: from, position: last } = before;
          const travelled = Math.hypot(drawn.x - from.x, drawn.y - from.y, drawn.z - from.z);
          const shifted = Math.hypot(
            position.x - drawn.x - (last.x - from.x),
            position.y - drawn.y - (last.y - from.y),
            position.z - drawn.z - (last.z - from.z),
          );
          furthestShift = Math.max(furthestShift, shifted);
          furthestOwnShift = Math.max(furthestOwnShift, shifted - travelled);
        }
        before = { bird: { ...drawn }, position: { ...position } };

        lowest = Math.min(lowest, position.y - groundHeight(position.x, position.z, WATER));
        for (const building of WALLS) {
          if (Math.abs(building.x - drawn.x) > 14 || Math.abs(building.z - drawn.z) > 14) continue;
          closest = Math.min(closest, gapTo(building, position));
          if (blocked(pose, drawn, building)) expect.fail(`seed ${seed}, step ${step}: the view is blocked`);
        }
        const view = [target.x - position.x, target.y - position.y, target.z - position.z] as const;
        const line = [drawn.x - position.x, drawn.y - position.y, drawn.z - position.z] as const;
        const cosine =
          (view[0] * line[0] + view[1] * line[1] + view[2] * line[2]) / (Math.hypot(...view) * Math.hypot(...line));
        widestAngle = Math.max(widestAngle, Math.acos(Math.min(cosine, 1)));
      }
    }
    expect(modes.size).toBe(5);
    expect(closest).toBeGreaterThan(NEAR_PLANE_REACH);
    expect(lowest).toBeGreaterThanOrEqual(0.1);
    expect(furthestOwnShift).toBeLessThan(MAX_SHIFT_SPEED * FRAME + 1e-6);
    expect(furthestShift).toBeLessThan(0.4);
    // Half of the vertical field of view is 32.5 degrees.
    expect((widestAngle * 180) / Math.PI).toBeLessThan(28);
  }, 30_000);
});
