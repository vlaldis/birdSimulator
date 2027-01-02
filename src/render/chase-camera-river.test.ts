import { describe, expect, it } from 'vitest';
import type { Building } from '../sim/city';
import { groundHeight, resolveCollision } from '../sim/collision';
import { BIRD_RADIUS, STAND_HEIGHT, START, type BirdState } from '../sim/flight';
import { CAMERA_MARGIN, createChaseCamera, LOOK_FULL_ANGLE, LOOK_MIN_DISTANCE, MAX_SHIFT_SPEED } from './chase-camera';
import { createLookAround, type LookAngles } from './look-around';

const FRAME = 1 / 60;
/** A quarter of a second: the longest time that something may hide the bird. */
const MAX_HIDDEN_FRAMES = 15;
/** The corners of the near plane reach this far on a 32:9 screen. */
const NEAR_PLANE_REACH = 0.08;
const ROUNDING = 1e-5;
const STRAIGHT: LookAngles = { yaw: 0, pitch: 0 };

// A river 16 m wide along X, with a bridge over it, a pier under that and a parapet on one side.
const WATER: Building = { x: 0, z: 0, width: 120, depth: 16, height: -3.5, water: true };
const BANKS: readonly Building[] = [
  { x: 0, z: -8.5, width: 122, depth: 1, height: 0, base: -4.5 },
  { x: 0, z: 8.5, width: 122, depth: 1, height: 0, base: -4.5 },
  { x: -60.5, z: 0, width: 1, depth: 16, height: 0, base: -4.5 },
  { x: 60.5, z: 0, width: 1, depth: 16, height: 0, base: -4.5 },
];
const DECK: Building = { x: 0, z: 0, width: 14, depth: 18, height: 0, base: -0.5 };
const PIER: Building = { x: 0, z: 0, width: 10, depth: 1, height: -0.5, base: -4.5 };
const PARAPET: Building = { x: 7.1, z: 0, width: 0.2, depth: 18, height: 1, base: -0.5 };
const WALLS = [...BANKS, DECK, PIER, PARAPET];
const RIVER = [WATER, ...WALLS];
/** Where a bird touches the deck from below. */
const UNDER_DECK = -0.5 - BIRD_RADIUS;
const AFLOAT = -3.5 + STAND_HEIGHT;

const flying = (x: number, y: number, z: number, yaw = 0): BirdState => ({ ...START, x, y, z, yaw });
const floating = (x: number, z: number, yaw = 0): BirdState => ({ ...flying(x, AFLOAT, z, yaw), mode: 'walking', speed: 0 });

type Point = Readonly<Record<'x' | 'y' | 'z', number>>;

/** Free space between a point and the nearest face; negative inside. */
const gapTo = ({ x, z, width, depth, height, base = -Infinity }: Building, point: Point) =>
  Math.max(Math.abs(point.x - x) - width / 2, Math.abs(point.z - z) - depth / 2, point.y - height, base - point.y);

const isHidden = (bird: Point, camera: Point) =>
  Array.from({ length: 101 }, (_, i) => i / 100).some((t) => {
    const mix = (axis: keyof Point) => bird[axis] + (camera[axis] - bird[axis]) * t;
    const point = { x: mix('x'), y: mix('y'), z: mix('z') };
    return WALLS.some((wall) => gapTo(wall, point) < -ROUNDING);
  });

/** Follows a bird, checks every picture and returns the camera's place. */
function createWatcher() {
  const follow = createChaseCamera(RIVER);
  let hidden = 0;
  let before: { bird: BirdState; camera: Point } | undefined;
  const seen = { furthest: 0, fastest: 0 };
  const watch = (bird: BirdState, look = STRAIGHT): Point => {
    const camera = { ...follow(bird, FRAME, look).position };
    const where = `bird at ${bird.x}, ${bird.y}, ${bird.z}, camera at ${camera.x}, ${camera.y}, ${camera.z}`;
    const gap = Math.min(...WALLS.map((wall) => gapTo(wall, camera)));
    if (gap <= NEAR_PLANE_REACH) expect.fail(`${gap} m from something solid, ${where}`);
    const above = camera.y - groundHeight(camera.x, camera.z, RIVER);
    if (above < 0.1 - ROUNDING) expect.fail(`${above} m above the ground, ${where}`);
    const distance = Math.hypot(camera.x - bird.x, camera.y - bird.y, camera.z - bird.z);
    const nearest = LOOK_MIN_DISTANCE * Math.min(1, Math.hypot(look.yaw, look.pitch) / LOOK_FULL_ANGLE);
    if (distance < nearest - ROUNDING) expect.fail(`${distance} m from the bird, ${where}`);
    hidden = isHidden(bird, camera) ? hidden + 1 : 0;
    if (hidden > MAX_HIDDEN_FRAMES) expect.fail(`the bird is hidden for too long, ${where}`);
    seen.furthest = Math.max(seen.furthest, distance);
    if (before) {
      const { bird: from, camera: last } = before;
      const shifted = Math.hypot(camera.x - last.x - bird.x + from.x, camera.y - last.y - bird.y + from.y, camera.z - last.z - bird.z + from.z);
      // A wall may hold the camera while the bird goes on; the rest is its own movement.
      seen.fastest = Math.max(seen.fastest, shifted - Math.hypot(bird.x - from.x, bird.y - from.y, bird.z - from.z));
    }
    before = { bird, camera };
    return camera;
  };
  return { watch, seen };
}

/** A bird that flies, or paddles, at random along the river, under and over the bridge and over the banks. */
function wander(seed: number, paddles: boolean, looks: boolean) {
  let state = seed * 77;
  const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
  const { watch, seen } = createWatcher();
  const lookAround = createLookAround();
  const step = (paddles ? 0.4 : START.speed) * FRAME;
  const x = random() * 40 - 20;
  let bird = paddles ? floating(x, 4) : flying(x, 2, 4);
  let turn = 0;
  let climb = 0;
  let stick = { yaw: 0, pitch: 0, active: false };
  const places = { under: 0, beyondBank: 0 };
  for (let i = 0; i < 1800; i++) {
    if (i % 25 === 0) {
      turn = Math.round(random() * 2 - 1);
      climb = bird.y > 2.5 ? -1 : Math.round(random() * 2 - 1);
      if (Math.hypot(bird.x, bird.z * 3) > 40) turn = Math.sign(Math.sin(Math.atan2(-bird.x, bird.z) - bird.yaw));
    }
    if (i % 70 === 0) {
      const active = looks && random() < 0.7;
      const most = (speed: number) => (active ? (random() * 2 - 1) * speed * FRAME : 0);
      stick = { yaw: most(6), pitch: most(2), active };
    }
    const yaw = bird.yaw + turn * 2 * FRAME;
    const pitch = paddles ? 0 : bird.pitch + (climb * 0.6 - bird.pitch) * 0.08;
    let next: Point = {
      x: bird.x + Math.sin(yaw) * Math.cos(pitch) * step,
      y: bird.y + Math.sin(pitch) * step,
      z: bird.z - Math.cos(yaw) * Math.cos(pitch) * step,
    };
    for (let j = 0; j < 4; j++) next = resolveCollision(next.x, next.y, next.z, BIRD_RADIUS, RIVER) ?? next;
    const y = paddles ? AFLOAT : Math.max(next.y, groundHeight(next.x, next.z, RIVER) + BIRD_RADIUS);
    const isStuck = resolveCollision(next.x, y, next.z, BIRD_RADIUS - 0.01, RIVER);
    bird = { ...bird, yaw, pitch, ...(isStuck ? {} : { x: next.x, y, z: next.z }) };
    watch(bird, looks ? lookAround(stick, bird, FRAME) : STRAIGHT);
    if (bird.y < -0.5 && Math.abs(bird.x) < 7) places.under++;
    if (Math.abs(bird.z) > 9) places.beyondBank++;
  }
  return { ...seen, ...places };
}

describe('the chase camera at the river', () => {
  it('follows a bird under the bridge at any height, both ways, without staying behind', () => {
    for (const z of [-7.8, -4, -0.7, 0.7, 4, 7.8]) {
      for (let y = -3.3; y <= UNDER_DECK; y += 0.1) {
        for (const way of [-1, 1]) {
          const { watch, seen } = createWatcher();
          for (let x = -15; x <= 15; x += START.speed * FRAME) watch(flying(x * way, y, z, (way * Math.PI) / 2));
          expect(seen.furthest).toBeLessThan(1.6);
          expect(seen.fastest).toBeLessThan(MAX_SHIFT_SPEED * FRAME + ROUNDING);
        }
      }
    }
  });

  it('does not move up or down when the bird crosses the banks at 1 m', () => {
    for (const way of [0, Math.PI]) {
      const { watch } = createWatcher();
      for (let z = 15; z >= -15; z -= START.speed * FRAME) {
        expect(watch(flying(20, 1, z * Math.cos(way), way)).y).toBeCloseTo(1.45, 9);
      }
    }
  });

  it('follows a dive over the bank down to the water', () => {
    for (const steepness of [0.2, 0.4, 0.7]) {
      const { watch, seen } = createWatcher();
      for (let z = 12; z > -7.8; z -= 16 * FRAME) watch(flying(20, Math.max(-3.3, Math.min(1, (z - 9) * steepness + 0.5)), z));
      expect(seen.furthest).toBeLessThan(2);
      expect(seen.fastest).toBeLessThan(MAX_SHIFT_SPEED * FRAME + ROUNDING);
    }
  });

  it('stays above the water and out of the bank behind a bird that floats beside it', () => {
    for (const z of [0, 7.8]) {
      for (let yaw = -Math.PI; yaw <= Math.PI; yaw += 0.1) {
        const { position } = createChaseCamera(RIVER)(floating(20, z, yaw), 0);
        expect(position.y).toBeCloseTo(AFLOAT + 0.16);
        expect(position.z).toBeLessThan(8 - CAMERA_MARGIN + ROUNDING);
      }
    }
  });

  it('can be turned all the way around a bird below the street, also right under the bridge and beside a pier', () => {
    const places = [floating(20, 7.8), floating(0, 7.8), floating(0, 0.7), flying(0, UNDER_DECK, 7.8), flying(0, UNDER_DECK, 0.7), flying(6.9, UNDER_DECK, 7.8)];
    for (const bird of places) {
      for (const speed of [0.5, 2.5, -4.5]) {
        for (const pitch of [-0.87, 0, 0.17]) {
          const { watch } = createWatcher();
          for (let angle = 0; angle < 4 * Math.PI; angle += Math.abs(speed) * FRAME) {
            watch(bird, { yaw: Math.sign(speed) * (((angle + Math.PI) % (2 * Math.PI)) - Math.PI), pitch });
          }
        }
      }
    }
  });

  it('goes below a bird that touches the bridge when there is no room above', () => {
    // From the front at a bird that faces the bank: the wall pushes the camera onto the bird.
    const bird = flying(3, UNDER_DECK, 7.8, Math.PI);
    const { position } = createChaseCamera(RIVER)(bird, 0, { yaw: Math.PI, pitch: 0 });
    expect(position.y).toBeLessThan(bird.y);
    expect(Math.hypot(position.x - bird.x, position.y - bird.y, position.z - bird.z)).toBeCloseTo(LOOK_MIN_DISTANCE);
  });

  it.each([
    ['flying', false, false],
    ['flying and looking around', false, true],
    ['paddling', true, false],
    ['paddling and looking around', true, true],
  ])('keeps its rules on long random ways, %s', (_way, paddles, looks) => {
    const total = { under: 0, beyondBank: 0 };
    for (let seed = 1; seed <= 12; seed++) {
      const { furthest, fastest, under, beyondBank } = wander(seed, paddles, looks);
      total.under += under;
      total.beyondBank += beyondBank;
      // Looking around may cut to a clear place, so there the camera may jump.
      if (looks) continue;
      expect(furthest).toBeLessThan(1.6);
      expect(fastest).toBeLessThan(MAX_SHIFT_SPEED * FRAME * Math.SQRT2 + ROUNDING);
    }
    if (paddles) return;
    expect(total.under).toBeGreaterThan(200);
    expect(total.beyondBank).toBeGreaterThan(200);
  });

  it('does not stay behind at the side of the bridge when the bird gets away under it', () => {
    // Found among 400 ways: a camera that only follows straight ends up 8 to 15 m behind in each of these.
    for (const seed of [38, 152, 241, 358]) expect(wander(seed, false, true).furthest, `seed ${seed}`).toBeLessThan(4.5);
  });
});
