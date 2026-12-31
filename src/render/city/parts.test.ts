import { describe, expect, it } from 'vitest';
import { CASTER_INSET } from './buildings';
import type { MeshBuilder } from './mesh-builder';
import {
  BAY_WIDTH,
  createBay,
  createCornice,
  createDoor,
  createRoofUnit,
  createShop,
  createSignText,
  GROUND_HEIGHT,
  SIGN,
  STOREY_HEIGHT,
} from './parts';
import { SHOP_NAMES } from './style';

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

  it.each(SHOP_NAMES)('fits the name %s on the sign', (name) => {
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
