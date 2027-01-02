import { describe, expect, it } from 'vitest';
import { STAND_HEIGHT, START } from '../../sim/flight';
import { createContactSpot } from './contact-spot';
import { NANDAY } from './species';

const house = { x: 0, z: 0, width: 10, depth: 10, height: 10 };

describe('createContactSpot', () => {
  const spot = createContactSpot(NANDAY, [house]);
  const at = (x: number, feet: number) => {
    spot.update({ ...START, x, y: feet + STAND_HEIGHT, z: 0 });
    return { height: spot.object.position.y, opacity: spot.object.material.opacity };
  };

  it('lies on the street or on the roof below the bird', () => {
    expect(at(20, 0).height).toBe(0);
    expect(at(0, 10).height).toBe(10);
    expect(at(0, 10.3).height).toBe(10);
  });

  it('fades with the height above the ground', () => {
    const standing = at(20, 0).opacity;
    expect(standing).toBeGreaterThan(0.2);
    expect(at(0, 10).opacity).toBeCloseTo(standing);
    expect(at(20, 0.25).opacity).toBeCloseTo(standing / 2);
    expect(at(20, 0.5).opacity).toBe(0);
    expect(at(20, 15).opacity).toBe(0);
  });

  it('is missing on water, but not on a bridge over it', () => {
    const pond = { x: 0, z: 0, width: 10, depth: 10, height: -3, water: true as const };
    const deck = { x: 0, z: 0, width: 4, depth: 10, height: 0, base: -0.5 };
    const above = createContactSpot(NANDAY, [pond, deck]);
    const opacityAt = (x: number, feet: number) => {
      above.update({ ...START, x, y: feet + STAND_HEIGHT, z: 0 });
      return above.object.material.opacity;
    };
    expect(opacityAt(4, -3)).toBe(0);
    expect(opacityAt(0, -3)).toBe(0);
    expect(opacityAt(0, 0)).toBeGreaterThan(0.2);
  });
});
