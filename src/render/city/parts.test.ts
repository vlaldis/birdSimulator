import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CASTER_INSET } from './buildings';
import type { DetailRanges, MeshBuilder } from './mesh-builder';
import {
  BAY_WIDTH,
  createBay,
  createCorner,
  createCornice,
  createDoor,
  createGoods,
  createRoofUnit,
  createShop,
  createSignText,
  GOODS,
  GROUND_HEIGHT,
  ROOF_UNIT_CORES,
  SIGN,
  STOREY_HEIGHT,
} from './parts';
import { SHOPS } from './style';

/** The camera keeps 0.1 m from walls, so nothing may stick out further than this. */
const MAX_LEDGE = 0.06;
const ROUNDING = 1e-6;

function boundsOf(part: MeshBuilder) {
  const geometry = part.build();
  geometry.computeBoundingBox();
  return geometry.boundingBox!;
}

describe('facade parts', () => {
  it.each([
    ['window with shutters', createBay(0), STOREY_HEIGHT],
    ['wide window', createBay(1), STOREY_HEIGHT],
    ['shop with a door', createShop(0), GROUND_HEIGHT],
    ['shop with a blind', createShop(1), GROUND_HEIGHT],
    ['front door', createDoor(), GROUND_HEIGHT],
  ])('fits the bay and stays close to the wall: %s', (_name, part, height) => {
    const { min, max } = boundsOf(part);
    expect([min.x, min.y]).toEqual([0, 0]);
    expect(max.x).toBeCloseTo(BAY_WIDTH);
    expect(max.y).toBeCloseTo(height);
    expect(max.z).toBeLessThanOrEqual(MAX_LEDGE + ROUNDING);
    // Deeper recesses would show the box that casts the shadow.
    expect(min.z).toBeGreaterThan(-CASTER_INSET);
  });

  it('keeps the cornice below the edge of the roof', () => {
    const { max } = boundsOf(createCornice(16, MAX_LEDGE));
    expect(max.y).toBeCloseTo(0);
    expect(max.z).toBeLessThanOrEqual(MAX_LEDGE + ROUNDING);
  });

  it.each(SHOPS)('fits the name $name on the sign', ({ name }) => {
    const { min, max } = boundsOf(createSignText(name));
    expect(min.x).toBeGreaterThan(SIGN[0]);
    expect(max.x).toBeLessThan(SIGN[2]);
    expect(min.y).toBeGreaterThan(SIGN[1]);
    expect(max.y).toBeLessThan(SIGN[3]);
    expect(max.z).toBeLessThanOrEqual(MAX_LEDGE + ROUNDING);
  });
});

describe('roof units', () => {
  it.each(['chimney', 'aircon', 'vent'] as const)('fills exactly the box the bird collides with: %s', (kind) => {
    const { min, max } = boundsOf(createRoofUnit(kind));
    for (const [value, expected] of [
      [min.x, -0.5],
      [max.x, 0.5],
      [min.y, 0],
      [max.y, 1],
      [min.z, -0.5],
      [max.z, 0.5],
    ] as const) {
      expect(Math.abs(value - expected)).toBeLessThan(0.05);
      expect(Math.abs(value)).toBeLessThanOrEqual(Math.abs(expected) + ROUNDING);
    }
  });
});

const KINDS = ['chimney', 'aircon', 'vent'] as const;

/** Looks at a part along many lines and returns the first face on each. Both sides of every face can be hit. */
function createProbe(part: MeshBuilder, range: keyof DetailRanges = 'full') {
  const geometry = part.build();
  geometry.setDrawRange(...(geometry.userData['ranges'] as DetailRanges)[range]);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const ray = new THREE.Raycaster();
  return (from: THREE.Vector3, direction: THREE.Vector3): 'front' | 'back' | 'nothing' => {
    ray.set(from, direction.normalize());
    const hit = ray.intersectObject(mesh)[0];
    if (!hit) return 'nothing';
    return hit.face!.normal.dot(direction) < 0 ? 'front' : 'back';
  };
}

describe('detail by distance', () => {
  it.each([
    ['window with shutters', createBay(0), STOREY_HEIGHT],
    ['wide window', createBay(1), STOREY_HEIGHT],
    ['shop with a door', createShop(0), GROUND_HEIGHT],
    ['shop with a blind', createShop(1), GROUND_HEIGHT],
  ])('leaves no hole in the wall at any distance: %s', (_name, part, height) => {
    for (const range of ['plain', 'coarse', 'full'] as const) {
      const probe = createProbe(part, range);
      for (let i = 0; i < 1500; i++) {
        const from = new THREE.Vector3(0.001 + ((i * 0.7548) % 1) * (BAY_WIDTH - 0.002), 0.001 + ((i * 0.5698) % 1) * (height - 0.002), 1);
        expect(probe(from, new THREE.Vector3(0, 0, -1)), `${range} at ${from.x}, ${from.y}`).toBe('front');
      }
    }
  });

  it('is cheaper from afar, and parts without a plain version stay', () => {
    const count = (part: MeshBuilder, range: keyof DetailRanges) => (part.build().userData['ranges'] as DetailRanges)[range][1];
    for (const part of [createBay(0), createBay(1), createShop(0)]) {
      expect(count(part, 'plain')).toBeLessThan(count(part, 'coarse'));
      expect(count(part, 'coarse')).toBeLessThan(count(part, 'full'));
    }
    for (const part of [createCorner(), ...GOODS.map(createGoods)]) expect(count(part, 'plain')).toBe(count(part, 'coarse'));
  });
});

describe('hidden parts', () => {
  it.each(KINDS)('keeps the shadow box inside the drawn %s', (kind) => {
    const probe = createProbe(createRoofUnit(kind));
    const [side, top] = ROOF_UNIT_CORES[kind];
    const visible: string[] = [];
    for (let level = 0; level <= 20; level++) {
      for (let i = 0; i < 40; i++) {
        // Around the walls of the box, from just above the roof to its top, seen from inside.
        const along = ((i % 10) / 10 - 0.5) * side;
        const [x, z] = [[along, -side / 2], [side / 2, along], [-along, side / 2], [-side / 2, -along]][Math.floor(i / 10)]!;
        const from = new THREE.Vector3(x, 0.01 + (level / 20) * (top - 0.01), z);
        if (probe(from, new THREE.Vector3(x, 0, z)) !== 'back') visible.push(`${from.toArray().map((v) => v.toFixed(2))}`);
      }
    }
    expect(visible).toEqual([]);
  });

  it.each([
    ...KINDS.map((kind) => [kind, createRoofUnit(kind)] as const),
    ...GOODS.map((goods) => [goods, createGoods(goods)] as const),
  ])('shows no missing faces: %s', (_name, part) => {
    const probe = createProbe(part);
    const { min, max } = boundsOf(part);
    const middle = min.clone().add(max).divideScalar(2);
    const size = max.distanceTo(min);
    const isUnit = max.y === 1 && min.x < -0.4;
    let seen = 0;
    for (let i = 0; i < 4000; i++) {
      // Spread evenly over the box and all directions; goods are seen only through the shop window.
      const share = (step: number) => (i * step) % 1;
      const target = new THREE.Vector3(
        min.x + share(0.7548) * (max.x - min.x),
        min.y + share(0.5698) * (max.y - min.y),
        min.z + share(0.3247) * (max.z - min.z),
      );
      const angle = isUnit ? share(0.618) * 2 * Math.PI : (0.2 + 0.6 * share(0.618)) * Math.PI;
      const direction = new THREE.Vector3(Math.cos(angle), share(0.4142) * 1.6 - 0.8, Math.sin(angle));
      const from = target.clone().addScaledVector(direction, 2 * size);
      // Nothing is seen from below the ground it stands on.
      if (from.y < min.y) continue;
      const face = probe(from, direction.negate());
      if (face === 'back') expect.fail(`open from ${from.sub(middle).toArray().map((v) => v.toFixed(2))} at ${target.toArray().map((v) => v.toFixed(2))}`);
      if (face === 'front') seen++;
    }
    expect(seen).toBeGreaterThan(500);
  });
});
