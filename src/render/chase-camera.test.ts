import { describe, expect, it } from 'vitest';
import type { Building } from '../sim/city';
import { START, type BirdState } from '../sim/flight';
import { CAMERA_MARGIN, createChaseCamera, type ChasePose } from './chase-camera';

const FRAME = 1 / 60;
const TOWER: Building = { x: 0, z: 0, width: 16, depth: 16, height: 30 };
/** Bird radius: the closest its centre gets to a wall. */
const TOUCHING = 8.6;

const birdAt = (x: number, y: number, z: number, yaw = 0): BirdState => ({ ...START, x, y, z, yaw });
const distance = ({ position }: ChasePose, bird: BirdState) =>
  Math.hypot(position.x - bird.x, position.y - bird.y, position.z - bird.z);

/** True when some point between the bird and the camera is inside the building. */
function blocked({ position }: ChasePose, bird: BirdState, { x, z, width, depth, height }: Building): boolean {
  return Array.from({ length: 101 }, (_, i) => i / 100).some(
    (t) =>
      Math.abs(bird.x + (position.x - bird.x) * t - x) < width / 2 &&
      Math.abs(bird.z + (position.z - bird.z) * t - z) < depth / 2 &&
      bird.y + (position.y - bird.y) * t < height,
  );
}

describe('createChaseCamera', () => {
  it('starts 8 m behind and 3 m above the bird', () => {
    const { position } = createChaseCamera([])(birdAt(5, 20, 5, Math.PI / 2), 0);
    expect(position.x).toBeCloseTo(-3);
    expect(position.y).toBeCloseTo(23);
    expect(position.z).toBeCloseTo(5);
  });

  it('follows a turn and a climb with a lag, then catches up', () => {
    const follow = createChaseCamera([]);
    follow(birdAt(0, 20, 0), FRAME);
    const turned = birdAt(0, 25, 0, Math.PI / 2);
    const first = { ...follow(turned, FRAME).position };
    expect(first.x).toBeGreaterThan(-2);
    expect(first.y).toBeLessThan(24);
    for (let i = 0; i < 120; i++) follow(turned, FRAME);
    const { position } = follow(turned, FRAME);
    expect(position.x).toBeCloseTo(-8, 1);
    expect(position.y).toBeCloseTo(28, 1);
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
    expect(distance(pose, bird)).toBeGreaterThan(2.5);
  });

  it('moves in at once when a building blocks the view and eases back out', () => {
    const follow = createChaseCamera([TOWER]);
    follow(birdAt(20, 10, 0, Math.PI / 2), FRAME);
    const near = birdAt(10, 10, 0, Math.PI / 2);
    expect(follow(near, FRAME).position.x).toBeCloseTo(8 + CAMERA_MARGIN);

    const clear = birdAt(20, 10, 0, Math.PI / 2);
    const first = distance(follow(clear, FRAME), clear);
    expect(first).toBeLessThan(5);
    for (let i = 0; i < 180; i++) follow(clear, FRAME);
    expect(distance(follow(clear, FRAME), clear)).toBeCloseTo(Math.hypot(8, 3), 1);
  });

  it('keeps the bird in view when it drops over the edge of a roof', () => {
    const bird = birdAt(9, 27, 0, Math.PI / 2);
    expect(blocked(createChaseCamera([])(bird, 0), bird, TOWER)).toBe(true);
    expect(blocked(createChaseCamera([TOWER])(bird, 0), bird, TOWER)).toBe(false);
  });

  it('never has a building in the way while circling one closely', () => {
    const buildings = [TOWER, { ...TOWER, x: 26 }, { ...TOWER, z: 26 }, { ...TOWER, x: 26, z: 26 }];
    const follow = createChaseCamera(buildings);
    for (let i = 0; i < 3000; i++) {
      const angle = i / 90;
      // A square path with a changing height and heading, touching the walls of the tower.
      const reach = TOUCHING / Math.max(Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle)));
      const bird = birdAt(reach * Math.cos(angle), 16 + 14 * Math.sin(i / 200), reach * Math.sin(angle), i / 37);
      const pose = follow(bird, FRAME);
      for (const building of buildings) expect(blocked(pose, bird, building)).toBe(false);
    }
  });
});
