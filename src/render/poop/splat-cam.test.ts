import { describe, expect, it } from 'vitest';
import type { Building } from '../../sim/city';
import type { Person } from '../../sim/street-life';
import { chooseAngle, viewDistance } from './splat-cam';

const standing = (x: number, z: number, yaw = 0): Person => ({ id: 0, x, z, yaw, speed: 0, reaction: 'none' }) as Person;

describe('splat cam at the river', () => {
  const water: Building = { x: 0, z: 0, width: 120, depth: 16, height: -3.5, water: true };
  const bank: Building = { x: 0, z: 8.5, width: 120, depth: 1, height: 0, base: -4.5 };
  const deck: Building = { x: 0, z: 0, width: 14, depth: 18, height: 0, base: -0.5 };

  it('looks at the face of somebody on a bridge or on the quay, whatever is below', () => {
    for (let yaw = -3; yaw <= 3; yaw += 0.5) {
      for (const victim of [standing(0, 0, yaw), standing(30, 9.4, yaw)]) {
        expect(chooseAngle(victim, yaw, [], [water, bank, deck])).toBe(yaw);
      }
    }
  });

  it('may look under something that hangs above the line of sight, but not through it', () => {
    const roof = (base: number): Building => ({ x: 0, z: -1.5, width: 20, depth: 1, height: base + 0.5, base });
    expect(chooseAngle(standing(0, 0), 0, [], [roof(3.2)])).toBe(0);
    expect(chooseAngle(standing(0, 0), 0, [], [roof(2)])).not.toBe(0);
  });

  it('sees further only when there is water in the picture', () => {
    // The camera stands on the side that the angle points to and looks back, so at PI it looks over the river.
    expect(viewDistance(30, 9.4, Math.PI, [])).toBe(15);
    expect(viewDistance(30, 9.4, Math.PI, [water])).toBeCloseTo((15 * 6.25) / 2.75);
    expect(viewDistance(30, 9.4, 0, [water])).toBe(15);
  });
});
