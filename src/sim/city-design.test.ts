import { describe, expect, it } from 'vitest';
import { CITY, type Building } from './city';
import { CITY_DESIGN, designCity, NEIGHBOUR_STYLES, SOLIDS } from './city-design';
import { BIRD_RADIUS, START, stepFlight, type BirdState } from './flight';

const EPSILON = 1e-9;
const units = CITY_DESIGN.flatMap(({ building, roof }) => roof.map((unit) => ({ building, ...unit })));

/** Free space between two boxes seen from above; negative when they overlap. */
const gap = (a: Building, b: Building) =>
  Math.max(Math.abs(a.x - b.x) - (a.width + b.width) / 2, Math.abs(a.z - b.z) - (a.depth + b.depth) / 2);

function expectWithin(value: number, min: number, max: number) {
  expect(value).toBeGreaterThanOrEqual(min - EPSILON);
  expect(value).toBeLessThanOrEqual(max + EPSILON);
}

function expectFloorsFit(designs: ReturnType<typeof designCity>) {
  for (const { building, groundHeight, storeys, storeyHeight } of designs) {
    expect(Number.isInteger(storeys)).toBe(true);
    expect(storeys).toBeGreaterThanOrEqual(1);
    expectWithin(groundHeight, 3.4, 4.6);
    expectWithin(storeyHeight, 2.8, 3.4);
    expectWithin(building.height - groundHeight - storeys * storeyHeight, 0.4, 1.3);
  }
}

describe('designCity', () => {
  it('designs every building, in order and identically on every run', () => {
    expect(CITY_DESIGN.map((design) => design.building)).toEqual(CITY);
    expect(designCity(CITY)).toEqual(CITY_DESIGN);
  });

  it('keeps floor heights in range for every building', () => {
    expectFloorsFit(CITY_DESIGN);
  });

  it('fits floors into the lowest and highest single-storey houses', () => {
    const house = { ...CITY[0]!, height: 6.65 };
    expectFloorsFit(designCity([house, { ...house, height: 9.25 }]));
  });

  it('rejects a height that no floors add up to', () => {
    expect(() => designCity([{ ...CITY[0]!, height: 5 }])).toThrow(RangeError);
  });

  it('gives every building shops and at least one door, at most one per side', () => {
    for (const { ground, baysPerSide } of CITY_DESIGN) {
      expect(baysPerSide).toBe(5);
      expect(ground).toHaveLength(4 * baysPerSide);
      expect(ground).toContain('shop');
      expect(ground).toContain('door');
      for (let side = 0; side < 4; side++) {
        const doors = ground.slice(side * baysPerSide, (side + 1) * baysPerSide).filter((bay) => bay === 'door');
        expect(doors.length).toBeLessThanOrEqual(1);
      }
    }
  });

  it('gives neighbours different variants, also in the style derived from them', () => {
    CITY_DESIGN.forEach((a, i) => {
      expect(Number.isInteger(a.variant) && a.variant >= 0).toBe(true);
      for (const b of CITY_DESIGN.slice(i + 1)) {
        if (gap(a.building, b.building) < 20) {
          expect(a.variant % NEIGHBOUR_STYLES).not.toBe(b.variant % NEIGHBOUR_STYLES);
        }
      }
    });
  });

  it('uses every window style, roof unit kind and number of units', () => {
    expect(new Set(CITY_DESIGN.map((design) => design.windowStyle))).toEqual(new Set([0, 1]));
    expect(new Set(units.map((unit) => unit.kind))).toEqual(new Set(['chimney', 'aircon', 'vent']));
    expect(new Set(CITY_DESIGN.map((design) => design.roof.length))).toEqual(new Set([1, 2, 3, 4]));
  });

  it('keeps roof units 1 m from the roof edge and from each other', () => {
    for (const { building, roof } of CITY_DESIGN) {
      roof.forEach(({ box }, i) => {
        expect(building.width / 2 - Math.abs(box.x - building.x) - box.width / 2).toBeGreaterThanOrEqual(1 - EPSILON);
        expect(building.depth / 2 - Math.abs(box.z - building.z) - box.depth / 2).toBeGreaterThanOrEqual(1 - EPSILON);
        for (const other of roof.slice(i + 1)) expect(gap(box, other.box)).toBeGreaterThanOrEqual(1 - EPSILON);
      });
    }
  });

  it('raises roof units clearly above the roof', () => {
    for (const { building, box } of units) expect(box.height).toBeGreaterThan(building.height + 0.5);
  });
});

describe('SOLIDS', () => {
  it('lists the city first, then every roof unit', () => {
    expect(SOLIDS.slice(0, CITY.length)).toEqual(CITY);
    expect(SOLIDS.slice(CITY.length)).toEqual(units.map((unit) => unit.box));
  });

  /** Flies level towards -Z at the middle of a chimney, from 3 m in front of it. */
  function flyAtChimney(height: (chimney: Building, roof: number) => number) {
    const { building, box } = units.find((unit) => unit.kind === 'chimney')!;
    const front = box.z + box.depth / 2;
    let bird: BirdState = { ...START, x: box.x, y: height(box, building.height), z: front + 3 };
    const states: BirdState[] = [];
    for (let i = 0; i < 30; i++) states.push((bird = stepFlight(bird, { turn: 0, climb: 0 }, 1 / 60, SOLIDS)));
    return { box, front, states };
  }

  it('stops the bird at a chimney', () => {
    const { box, front, states } = flyAtChimney((chimney, roof) => (chimney.height + roof) / 2);
    expect(Math.min(...states.map((bird) => bird.speed))).toBeCloseTo(5, 0);
    for (const { x, z } of states) {
      if (Math.abs(x - box.x) < box.width / 2) expect(z).toBeGreaterThanOrEqual(front + BIRD_RADIUS - EPSILON);
    }
  });

  it('lets the bird fly clear above a chimney', () => {
    const { box, states } = flyAtChimney((chimney) => chimney.height + BIRD_RADIUS + 0.01);
    expect(Math.min(...states.map((bird) => bird.speed))).toBeCloseTo(START.speed);
    expect(states.at(-1)!.z).toBeLessThan(box.z - box.depth / 2);
  });
});
