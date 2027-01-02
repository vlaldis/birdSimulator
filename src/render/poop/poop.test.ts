import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Building } from '../../sim/city';
import { DIRTY_TIME, SPLAT_LIFETIME } from '../../sim/poop';
import type { Person, StreetLife } from '../../sim/street-life';
import { streakText } from '../hud';
import { createAimBadge, HANDOVER, placeBadge, showsBadge, type BadgePlace } from './aim-badge';
import { BURST_TIME, createDrops } from './drops';
import { createGlide } from './glide';
import { createMarker } from './marker';
import { SHOW_TIME } from './close-up';
import { chooseAngle, slideAt } from './splat-cam';
import { splatScale, splatSize } from './splats';
import { layOnSurface } from './surface';

const axis = (x: number, y: number, z: number, turn: THREE.Quaternion) => new THREE.Vector3(x, y, z).applyQuaternion(turn);

describe('layOnSurface', () => {
  const walls = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]] as const;

  it.each(walls)('lies on the wall (%i, %i, %i) with the drip down', (nx, ny, nz) => {
    const turn = layOnSurface({ nx, ny, nz }, 1.3, new THREE.Quaternion());
    expect(axis(0, 1, 0, turn).distanceTo(new THREE.Vector3(nx, ny, nz))).toBeCloseTo(0);
    expect(axis(0, 0, 1, turn).y).toBeCloseTo(-1);
  });

  it('lies flat on a street in the given direction', () => {
    const turn = layOnSurface({ nx: 0, ny: 1, nz: 0 }, 0.7, new THREE.Quaternion());
    expect(axis(0, 1, 0, turn).y).toBeCloseTo(1);
    expect(axis(0, 0, 1, turn).x).toBeCloseTo(Math.sin(0.7));
    expect(axis(0, 0, 1, turn).z).toBeCloseTo(Math.cos(0.7));
  });
});

describe('drops', () => {
  const life = (changes: Partial<StreetLife>): StreetLife => ({
    random: { seed: 0 },
    people: [],
    drops: [],
    splats: [],
    ripples: [],
    nextId: 0,
    ...changes,
  });
  const person = (dirtyFor: number) => ({ id: 0, x: 0, z: 0, yaw: 0, seat: -1, height: 1.7, dirtyFor }) as Person;
  const drops = createDrops();
  const count = (changes: Partial<StreetLife>) => {
    drops.update(life(changes), 0);
    return (drops.object as THREE.InstancedMesh).count;
  };

  it('burst on a person and on a street just after the hit', () => {
    const splat = { id: 1, x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, room: 14 };
    expect(count({ people: [person(0)] })).toBe(0);
    expect(count({ people: [person(DIRTY_TIME)] })).toBeGreaterThan(5);
    expect(count({ people: [person(DIRTY_TIME - BURST_TIME - 0.01)] })).toBe(0);
    expect(count({ splats: [{ ...splat, age: 0.1 }] })).toBeGreaterThan(5);
    expect(count({ splats: [{ ...splat, age: 1 }] })).toBe(0);
  });

  it('burst where they land, below the street too', () => {
    const splat = { id: 1, x: 0, y: -3, z: 0, nx: 0, ny: 1, nz: 0, room: 14 };
    const matrix = new THREE.Matrix4();
    /** Lowest and highest blob while the burst lasts. */
    const heights = (changes: (age: number) => Partial<StreetLife>) => {
      const all: number[] = [];
      for (let age = 0; age < BURST_TIME; age += 0.05) {
        for (let i = count(changes(age)) - 1; i >= 0; i--) {
          (drops.object as THREE.InstancedMesh).getMatrixAt(i, matrix);
          all.push(new THREE.Vector3().setFromMatrixPosition(matrix).y);
        }
      }
      return [Math.min(...all), Math.max(...all)] as const;
    };
    const [lowest, highest] = heights((age) => ({ splats: [{ ...splat, age }] }));
    expect(lowest).toBeGreaterThanOrEqual(-3);
    expect(highest).toBeLessThan(-2);
    // Under a bridge they fall.
    expect(heights((age) => ({ splats: [{ ...splat, y: -0.5, ny: -1, age }] }))[1]).toBeLessThanOrEqual(-0.5);
    const ripple = { id: 2, x: 0, y: -3.5, z: 0 };
    const ofDrop = heights((age) => ({ ripples: [{ ...ripple, size: 0.3, age }] }));
    const ofBird = heights((age) => ({ ripples: [{ ...ripple, size: 1, age }] }));
    expect(ofDrop[1]).toBeLessThan(-2.8);
    expect(ofBird[1]).toBeGreaterThan(ofDrop[1]);
    expect(count({ ripples: [{ ...ripple, size: 1, age: BURST_TIME }] })).toBe(0);
  });

  it('leave at the drawn tail, never rise and join their real path before they can hit', () => {
    const drop = { id: 1, x: 2, y: 20, z: 3, vx: 0, vy: 0, vz: -14, fallen: 0, owner: 0 };
    const falling = life({ drops: [drop] });
    const matrix = new THREE.Matrix4();
    const place = new THREE.Vector3();
    let last = Infinity;
    for (let fallen = 0; fallen <= 1.5; fallen += 0.01) {
      Object.assign(drop, { y: 20 - fallen, fallen });
      // The bird bounces on, which must not move a drop that has left it.
      drops.update(falling, 0, fallen === 0 ? 0.16 : -0.05);
      (drops.object as THREE.InstancedMesh).getMatrixAt(0, matrix);
      place.setFromMatrixPosition(matrix);
      if (fallen === 0) expect(place.y).toBeCloseTo(20.16);
      if (fallen >= 1) expect(place.y).toBeCloseTo(20 - fallen);
      expect(place.y).toBeLessThan(last);
      expect([place.x, place.z]).toEqual([2, 3]);
      last = place.y;
    }
  });
});

describe('splatSize', () => {
  it('spreads at once, stays and dries up at the end', () => {
    expect(splatSize(0)).toBeLessThan(0.5);
    expect(splatSize(1)).toBeCloseTo(1);
    expect(splatSize(60)).toBeCloseTo(1);
    expect(splatSize(SPLAT_LIFETIME)).toBe(0);
  });
});

describe('splatScale', () => {
  it('fits on a bench or a bin, and depends only on the splat on a street', () => {
    for (let id = 0; id < 20; id++) {
      // The furthest point of a splat is 0.56 m from its middle.
      expect(2 * 0.56 * splatScale(id, 0.4)).toBeLessThan(0.4);
      expect(splatScale(id, 14)).toBeGreaterThanOrEqual(0.85);
      expect(splatScale(id, 14)).toBe(splatScale(id, 30));
    }
  });
});

describe('splat cam', () => {
  const house: Building = { x: 0, z: 0, width: 16, depth: 16, height: 20 };

  const standing = (x: number, z: number, yaw = 0): Person =>
    ({ id: 0, x, z, yaw, speed: 0, reaction: 'none' }) as Person;
  const between = (a: number, b: number) => Math.acos(Math.cos(a - b));

  it('looks at the face, both at once and after the turn to the bird', () => {
    for (const [yaw, toBird] of [[1, 1], [0, 1], [2, 0.5], [3, 1]] as const) {
      const angle = chooseAngle(standing(30, 0, yaw), toBird, [], [house]);
      expect(between(angle, yaw)).toBeLessThan(1.3);
      expect(between(angle, toBird)).toBeLessThan(1.3);
    }
  });

  it('looks past another person in front of the victim', () => {
    const victim = standing(30, 0);
    expect(chooseAngle(victim, 0, [victim], [house])).toBeCloseTo(0);
    const other = standing(30, -1.2);
    const angle = chooseAngle(victim, 0, [victim, other], [house]);
    // At the distance of the other person the line of sight is at least half a metre aside.
    expect(Math.sin(between(angle, 0)) * 1.2).toBeGreaterThan(0.45);
  });

  it('never has a wall between itself and the person, from any direction of the bird', () => {
    for (let toBird = -3; toBird < 3.2; toBird += 0.1) {
      // As close to the wall as people get.
      const angle = chooseAngle(standing(8.45, 3, toBird * 2), toBird, [], [house]);
      for (let share = 0; share <= 1; share += 0.05) {
        expect(8.45 + Math.sin(angle) * 2.3 * share).toBeGreaterThan(8.1);
      }
    }
  });

  it('slides in, stays and slides out', () => {
    expect(slideAt(0)).toBe(0);
    expect(slideAt(SHOW_TIME / 2)).toBe(1);
    expect(slideAt(SHOW_TIME)).toBe(0);
  });

  it('stays where it is when somebody else is hit while it is open', () => {
    expect(slideAt(0, 1)).toBe(1);
    expect(slideAt(0, 0.4)).toBe(0.4);
    expect(slideAt(SHOW_TIME, 1)).toBe(0);
  });
});

describe('glide', () => {
  const flat = new THREE.Quaternion();
  const dt = 1 / 60;

  it('follows a steady landing exactly and slides over a jump', () => {
    const glide = createGlide();
    const landing = new THREE.Vector3();
    let largest = 0;
    const before = new THREE.Vector3();
    for (let i = 0; i < 60; i++) {
      landing.z -= 14 * dt;
      // From then on with a person.
      if (i === 30) landing.x += 1.5;
      if (i > 30) landing.z += 13 * dt;
      glide.update(landing, flat, dt);
      if (i > 0) largest = Math.max(largest, before.distanceTo(glide.place));
      before.copy(glide.place);
      if (i < 30) expect(glide.place.distanceTo(landing)).toBe(0);
    }
    expect(largest).toBeLessThan(0.5);
    expect(glide.place.distanceTo(landing)).toBeLessThan(0.05);
  });

  it('never goes past a person when the landing jumps in two consecutive frames', () => {
    const glide = createGlide();
    const landing = new THREE.Vector3();
    const before = new THREE.Vector3();
    for (let i = 0; i < 60; i++) {
      landing.z -= 14 * dt;
      if (i === 20) landing.x += 0.5;
      if (i === 21) landing.x += 2.4;
      glide.update(landing, flat, dt);
      expect(glide.place.x).toBeLessThanOrEqual(landing.x);
      if (i > 0) expect(before.distanceTo(glide.place)).toBeLessThan(1);
      before.copy(glide.place);
    }
    expect(glide.place.distanceTo(landing)).toBeLessThan(0.05);
  });

  it('starts at the landing after a reset', () => {
    const glide = createGlide();
    for (const z of [0, 1, 2]) glide.update(new THREE.Vector3(0, 0, z), flat, dt);
    glide.reset();
    glide.update(new THREE.Vector3(50, 0, 0), flat, dt);
    expect(glide.place.x).toBe(50);
  });
});

describe('placeBadge', () => {
  const place = (x: number, y: number, z: number, covered = 0): BadgePlace =>
    placeBadge(new THREE.Vector3(x, y, z), { x: 1, y: 0.5 }, 1000, 500, covered, { x: 0, y: 0, angle: 0, outside: 0 });

  it('is not needed while the ring is in the free part of the window', () => {
    expect(place(1, -1, -10)).toMatchObject({ x: 50, y: 50 });
    expect(place(1, -1, -10).outside).toBeLessThan(0);
    expect(place(0, -3.9, -10).outside).toBeLessThan(0);
    expect(place(0, -3.9, -10, 100).outside).toBeGreaterThan(0);
  });

  it('has a place for a landing exactly in the middle of the picture, in front of the camera and behind it', () => {
    const middle = place(0, 0, -10);
    expect(middle.outside).toBeLessThan(0);
    expect(middle.outside).toBeGreaterThan(-Infinity);
    expect(Math.hypot(middle.x, middle.y)).toBeCloseTo(0);
    const { x, y } = place(0, 0, 10);
    expect(x).toBe(0);
    expect(y).toBeCloseTo(250 - 44);
  });

  it('stays above the hint and points to a landing below', () => {
    const { x, y, angle } = place(0, -9, -10, 100);
    expect(x).toBe(0);
    expect(y).toBeLessThan(250 - 100);
    expect(angle).toBeCloseTo(Math.PI / 2);
  });

  it('moves without a jump from the ring to the edge and on behind the camera', () => {
    let last = place(1, -3, -10);
    for (let z = -10; z < 5; z += 0.001) {
      const next = place(1, -3, z);
      expect(Math.hypot(next.x - last.x, next.y - last.y)).toBeLessThan(1);
      last = next;
    }
    expect(last.outside).toBe(Infinity);
  });
});

describe('the ring', () => {
  it('is stronger on water than on a street, where there is no white foam', () => {
    const marker = createMarker();
    const ring = (marker.object as THREE.Mesh).material as THREE.Material;
    const opacityAt = (y: number) => {
      marker.update({ x: 0, y, z: 0, nx: 0, ny: 1, nz: 0, seconds: 1, willHit: false }, 1 / 60);
      return ring.opacity;
    };
    expect(opacityAt(-3.5)).toBeGreaterThan(opacityAt(0) + 0.2);
    marker.fade(1);
    expect(ring.opacity).toBe(0);
  });
});

describe('handover from the ring to the badge', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows exactly one of them in every picture, also while it switches', () => {
    const element = {
      dataset: {},
      style: { cssText: '', display: 'none' },
      innerHTML: '',
      querySelector: () => ({ setAttribute: () => {} }),
    };
    vi.stubGlobal('document', { createElement: () => element });
    vi.stubGlobal('window', { innerWidth: 1000, innerHeight: 500 });
    const badge = createAimBadge({ append: () => {} } as unknown as HTMLElement);
    const marker = createMarker();
    const ring = (marker.object as THREE.Mesh).material as THREE.Material;
    // Looks along -Z, so the landing leaves the picture at the bottom.
    const camera = new THREE.PerspectiveCamera(60, 2);
    camera.position.y = 10;
    camera.updateMatrixWorld();
    const seen: string[] = [];
    for (let i = 0; i <= 400; i++) {
      const y = 10 - 8 * Math.sin((i / 400) * Math.PI);
      marker.update({ x: 0, y, z: -10, nx: 0, ny: 1, nz: 0, seconds: 1, willHit: false }, 1 / 60);
      marker.fade(badge.update(marker.aim, camera, 0, 1 / 60));
      const badgeShows = element.style.display === 'block';
      // Nothing in between either: the ring is either gone or as strong as ever.
      expect(ring.opacity).toBe(badgeShows ? 0 : 0.5);
      const sign = badgeShows ? 'badge' : 'ring';
      if (seen.at(-1) !== sign) seen.push(sign);
    }
    expect(seen).toEqual(['ring', 'badge', 'ring']);
  });

  it('does not change while the landing sways at the edge', () => {
    for (const before of [false, true]) {
      let badge = before;
      for (let i = 0; i < 100; i++) {
        badge = showsBadge(Math.sin(i) * (HANDOVER - 1), badge);
        expect(badge).toBe(before);
      }
    }
    expect(showsBadge(HANDOVER + 1, false)).toBe(true);
    expect(showsBadge(-HANDOVER - 1, true)).toBe(false);
  });
});

describe('streakText', () => {
  it('appears from two hits in a row', () => {
    expect(streakText({ streak: 0 })).toBe('');
    expect(streakText({ streak: 1 })).toBe('');
    expect(streakText({ streak: 2 })).toBe('2 in a row!');
  });
});
