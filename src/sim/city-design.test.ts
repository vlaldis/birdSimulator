import { describe, expect, it } from 'vitest';
import { stepBird } from './bird';
import { CITY, type Building } from './city';
import { CITY_DESIGN, designCity, NEIGHBOUR_STYLES, SOLIDS } from './city-design';
import { BIRD_RADIUS, STAND_HEIGHT, START, type BirdState, type BirdIntent } from './flight';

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

  const STEP = 1 / 60;
  const NOTHING: BirdIntent = { turn: 0, climb: 0, takeOff: false };
  const HEADINGS = Array.from({ length: 8 }, (_, i) => (i * Math.PI) / 4);

  /** Free space between the centre of the bird and the nearest solid; 0 inside. */
  const clearance = (bird: BirdState, solids: readonly Building[]) => {
    let least = Infinity;
    for (const { x, z, width, depth, height } of solids) {
      const besideX = Math.max(Math.abs(bird.x - x) - width / 2, 0);
      const above = Math.max(bird.y - height, 0);
      const besideZ = Math.max(Math.abs(bird.z - z) - depth / 2, 0);
      least = Math.min(least, besideX * besideX + above * above + besideZ * besideZ);
    }
    return Math.sqrt(least);
  };

  /** The rest of the city is out of reach. */
  const solidsAround = (x: number, z: number) => SOLIDS.filter((solid) => Math.hypot(solid.x - x, solid.z - z) < 45);

  /** Every state until the bird stands, or for the given time. Fails if the bird ever gets into a solid. */
  function play(from: BirdState, seconds: number, intent = NOTHING, untilStanding = true): BirdState[] {
    const solids = solidsAround(from.x, from.z);
    const states: BirdState[] = [];
    let bird = from;
    for (let i = 0; i < seconds / STEP; i++) {
      states.push((bird = stepBird(bird, intent, STEP, solids)));
      const least = bird.mode === 'flying' ? BIRD_RADIUS - EPSILON : EPSILON;
      const gap = clearance(bird, solids);
      if (gap < least) expect.fail(`${bird.mode} ${gap} m from a solid, started at ${from.x}, ${from.z}, ${from.yaw}`);
      if (untilStanding && bird.mode === 'walking') break;
    }
    return states;
  }

  /** In flight, 1.8 m in front of the middle of a unit. */
  const towards = ({ box }: (typeof units)[number], yaw: number, y: number): BirdState => ({
    ...START,
    x: box.x - Math.sin(yaw) * 1.8,
    y,
    z: box.z + Math.cos(yaw) * 1.8,
    yaw,
  });

  it('makes the bird fall at every roof unit, from all sides, and land on the same roof', () => {
    for (const unit of units) {
      const { building, box } = unit;
      for (const yaw of HEADINGS) {
        const from = towards(unit, yaw, Math.max((box.height + building.height) / 2, building.height + BIRD_RADIUS + 0.01));
        const states = play(from, 5);
        expect(states.some((bird) => bird.mode === 'falling')).toBe(true);
        expect(states.at(-1)!.mode).toBe('walking');
        expect(states.at(-1)!.y).toBeCloseTo(building.height + STAND_HEIGHT);
      }
    }
  });

  it('keeps a bird out of every unit while it is steered down onto the roof in front of it', () => {
    for (const unit of units) {
      for (const yaw of HEADINGS) {
        for (const above of [0.25, 0.6, 1]) {
          const from = { ...towards(unit, yaw, unit.building.height + above), pitch: -0.5 };
          // Some start beyond the edge of the roof and end in the street.
          expect(play(from, 5, { ...NOTHING, climb: -1 }).at(-1)!.mode).toBe('walking');
        }
      }
    }
  });

  it('lets the bird stand on every unit and take off from it', () => {
    for (const { box } of units) {
      const above: BirdState = { ...START, mode: 'falling', speed: 0, x: box.x, y: box.height + 1, z: box.z };
      const standing = play(above, 2).at(-1)!;
      expect(standing.mode).toBe('walking');
      expect(standing.y).toBeCloseTo(box.height + STAND_HEIGHT);
      const hop = stepBird(standing, { ...NOTHING, takeOff: true }, STEP, SOLIDS);
      expect(play(hop, 1, NOTHING, false).at(-1)!.mode).toBe('flying');
    }
  });

  it('lets the bird take off beside every unit without a crash', () => {
    for (const { building, box } of units) {
      const solids = solidsAround(box.x, box.z);
      for (const yaw of HEADINGS) {
        // Touching the front of the unit and facing each way.
        const beside = { x: box.x, y: building.height + STAND_HEIGHT, z: box.z + box.depth / 2 + BIRD_RADIUS };
        const hop = stepBird({ ...START, mode: 'walking', speed: 0, ...beside, yaw }, { ...NOTHING, takeOff: true }, STEP, solids);
        expect(play(hop, 1.2, NOTHING, false).at(-1)!.mode).toBe('flying');
      }
    }
  }, 30_000);

  it('lets the bird fly clear above a chimney', () => {
    const unit = units.find(({ kind }) => kind === 'chimney')!;
    const states = play(towards(unit, 0, unit.box.height + BIRD_RADIUS + 0.01), 0.5);
    expect(states.every((bird) => bird.mode === 'flying')).toBe(true);
    expect(states.at(-1)!.z).toBeLessThan(unit.box.z - unit.box.depth / 2);
  });
});
