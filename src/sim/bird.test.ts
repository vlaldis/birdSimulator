import { describe, expect, it } from 'vitest';
import { stepBird } from './bird';
import { CITY, type Building } from './city';
import { resolveWalls } from './collision';
import { BIRD_RADIUS, STAND_HEIGHT, START, type BirdMode, type BirdState, type BirdIntent } from './flight';
import { solidsNear } from './solids';

const STEP = 1 / 60;
const NOTHING: BirdIntent = { turn: 0, climb: 0, takeOff: false };
const TAKE_OFF: BirdIntent = { ...NOTHING, takeOff: true };
const FORWARD: BirdIntent = { ...NOTHING, climb: 1 };
const BACK: BirdIntent = { ...NOTHING, climb: -1 };

/** On its feet, facing -Z. */
const standing: BirdState = { ...START, mode: 'walking', x: 0, y: STAND_HEIGHT, z: 0, speed: 0 };
const onRoof = (height: number, from: Partial<BirdState> = {}): BirdState => ({
  ...standing,
  y: height + STAND_HEIGHT,
  ...from,
});

/** Every state after each step. The first intent lasts one step, the second the rest. */
function play(
  from: BirdState,
  buildings: readonly Building[],
  seconds: number,
  first: BirdIntent = NOTHING,
  rest: BirdIntent = first,
): BirdState[] {
  const states: BirdState[] = [];
  let bird = from;
  for (let i = 0; i < Math.round(seconds / STEP); i++) {
    states.push((bird = stepBird(bird, i === 0 ? first : rest, STEP, buildings)));
  }
  return states;
}

/** Horizontal distance to a building; 0 inside. */
const gapTo = (building: Building, { x, z }: BirdState) =>
  Math.hypot(
    Math.max(Math.abs(x - building.x) - building.width / 2, 0),
    Math.max(Math.abs(z - building.z) - building.depth / 2, 0),
  );

/** A wall at z = -10, 40 m wide and 30 m high. */
const wall: Building = { x: 0, z: -15, width: 40, depth: 10, height: 30 };

/** A 10 m house with a chimney that runs down through it. The front of the house is at z = 5. */
const house: Building = { x: 0, z: 0, width: 10, depth: 10, height: 10 };
const chimney: Building = { x: 0, z: -2, width: 1, depth: 1, height: 11.5 };

describe('falling', () => {
  const hitAt = (y: number) => {
    const states = play({ ...START, x: 0, y, z: -8 }, [wall], 6);
    const hit = states.findIndex((bird) => bird.mode === 'falling');
    const landed = states.findIndex((bird) => bird.mode === 'walking');
    return { seconds: (landed - hit) * STEP, states, landed: states[landed]! };
  };

  it.each([
    [8, 0.8],
    [20, 1.35],
    [29.9, 1.8],
  ])('from %f m takes about %f s', (height, seconds) => {
    expect(Math.abs(hitAt(height).seconds - seconds)).toBeLessThan(0.05);
  });

  const landingTimes = (states: readonly BirdState[]) => {
    const start = states.findIndex((bird) => bird.mode === 'falling');
    const end = states.findIndex((bird, i) => i > start && bird.mode === 'walking');
    return states.slice(start, end).map((bird, i) => ({ told: bird.landsIn, real: (end - start - i) * STEP }));
  };

  it('knows from the hit on when it lands, also past a ledge', () => {
    // The bird bounces off the wall, over the edge of the ledge and down to the street.
    const ledge: Building = { x: 0, z: -9.95, width: 40, depth: 0.6, height: 12 };
    const runs = [
      play({ ...START, x: 0, y: 20, z: -8 }, [wall], 4),
      play({ ...START, x: 0, y: 20, z: -8 }, [wall, ledge], 4),
      play(onRoof(10, { z: 4, yaw: Math.PI }), [house], 5, FORWARD),
      play(onRoof(11.5, { z: -2, yaw: Math.PI }), [house, chimney], 2, FORWARD),
    ];
    for (const states of runs) {
      const times = landingTimes(states);
      expect(times.length).toBeGreaterThan(10);
      for (const { told, real } of times) expect(told).toBeCloseTo(real, 9);
      expect(states.at(-1)!.landsIn).toBe(0);
    }
  });

  it('ends standing on the street, a little away from the wall and facing the same way', () => {
    const { landed, states } = hitAt(20);
    expect(landed.y).toBe(STAND_HEIGHT);
    expect(landed).toMatchObject({ yaw: 0, vx: 0, vy: 0, vz: 0 });
    expect(landed.z).toBeGreaterThan(-9.8);
    expect(landed.z).toBeLessThan(-9);
    expect(states.at(-1)!.mode).toBe('walking');
    expect(states.at(-1)!.speed).toBeCloseTo(0);
  });

  it('ignores steering and take-off, also when the button is pressed all the way down', () => {
    const from = play({ ...START, x: 0, z: -8 }, [wall], 1).find((bird) => bird.mode === 'falling')!;
    const input = { turn: 1, climb: 1, takeOff: true };
    expect(play(from, [wall], 1, input)).toEqual(play(from, [wall], 1));
  });

  it('lands on the roof it touched', () => {
    const states = play({ ...START, x: 0, y: 14, z: 5 }, [{ ...wall, z: -50, depth: 100, height: 10 }], 5, BACK);
    const landed = states.find((bird) => bird.mode === 'walking')!;
    expect(landed.y).toBeCloseTo(10 + STAND_HEIGHT);
  });

  it('does not pass through a roof or into another building at full speed', () => {
    const opposite: Building = { ...wall, z: -4, depth: 10 };
    const falling: BirdState = { ...START, mode: 'falling', speed: 0, x: 0, y: 12, z: 1.25, vx: 0, vy: -22, vz: -5 };
    for (const bird of play(falling, [opposite], 3)) {
      expect(gapTo(opposite, bird)).toBeGreaterThanOrEqual(BIRD_RADIUS - 1e-9);
    }
    const ontoRoof = { ...falling, z: 0, vz: 0 };
    // Roofs at every height, so that some lie anywhere within the 0.37 m of a step.
    for (let height = 9; height < 10; height += 0.01) {
      expect(play(ontoRoof, [{ ...house, height }], 1).at(-1)!.y).toBeCloseTo(height + STAND_HEIGHT);
      const onChimney = play({ ...ontoRoof, z: -2 }, [{ ...house, height: 5 }, { ...chimney, height }], 1).at(-1)!;
      expect(onChimney.y).toBeCloseTo(height + STAND_HEIGHT);
    }
  });

  it('reaches the street beside a wall whose edge it touched', () => {
    // Just outside the wall, so that the body overlaps it as soon as the feet are below the roof.
    const falling: BirdState = { ...START, mode: 'falling', speed: 0, x: 0, y: 10.2, z: 5.01 };
    const states = play(falling, [house], 3);
    expect(states.at(-1)!).toMatchObject({ mode: 'walking', y: STAND_HEIGHT });
    let before = falling;
    for (const bird of states) {
      expect(bird.y).toBeLessThanOrEqual(before.y);
      expect(Math.abs(bird.z - before.z)).toBeLessThan(1.6 * STEP);
      before = bird;
    }
    expect(gapTo(house, states.at(-1)!)).toBeGreaterThanOrEqual(BIRD_RADIUS - 1e-9);
  });
});

describe('walking', () => {
  it('stays put for minutes without input', () => {
    expect(play(standing, [], 180).at(-1)!).toEqual(standing);
  });

  it('walks 1 m/s forward and 0.4 m/s back', () => {
    const forward = play(standing, [], 5, FORWARD).at(-1)!;
    expect(forward.speed).toBeCloseTo(1);
    expect(forward.z).toBeCloseTo(-5, 0);
    const back = play(standing, [], 5, BACK).at(-1)!;
    expect(back.speed).toBeCloseTo(-0.4);
    expect(back.z).toBeCloseTo(2, 0);
  });

  it('turns on the spot in both directions', () => {
    const right = play(standing, [], 2, { ...NOTHING, turn: 1 }).at(-1)!;
    expect(right).toMatchObject({ x: 0, z: 0 });
    expect(right.yaw).toBeGreaterThan(4);
    expect(play(standing, [], 2, { ...NOTHING, turn: -1 }).at(-1)!.yaw).toBeCloseTo(-right.yaw);
  });

  it('ignores a slightly tilted stick, but not a clear one', () => {
    expect(play(standing, [], 1, { ...NOTHING, climb: 0.14 }).at(-1)!.speed).toBe(0);
    expect(play(standing, [], 1, { ...NOTHING, climb: 0.15 }).at(-1)!.speed).toBeCloseTo(0.15);
  });

  it('is stopped by a wall and does not fall', () => {
    const states = play({ ...standing, z: -9 }, [wall], 3, FORWARD);
    expect(states.every((bird) => bird.mode === 'walking')).toBe(true);
    expect(states.at(-1)!.z).toBeCloseTo(-10 + BIRD_RADIUS);
    expect(states.at(-1)!.speed).toBeCloseTo(0);
  });

  it('slides along a wall without crawling', () => {
    const states = play({ ...standing, z: -9.8, yaw: Math.PI / 4 }, [wall], 3, FORWARD);
    // At 45 degrees, 0.71 m/s of the movement is along the wall.
    expect(states.at(-1)!.x).toBeGreaterThan(1.9);
    expect(states.at(-1)!.z).toBeCloseTo(-9.8);
  });

  it('stops in an inner corner without shaking', () => {
    const side: Building = { x: 10, z: 0, width: 10, depth: 40, height: 30 };
    const states = play({ ...standing, x: 4, z: -9, yaw: Math.PI / 4 }, [wall, side], 5, FORWARD);
    const last = states.at(-1)!;
    expect(last.x).toBeCloseTo(4.8);
    expect(last.z).toBeCloseTo(-9.8);
    expect(states.at(-2)!.x).toBeCloseTo(last.x, 6);
  });

  it('falls off the edge of a roof without popping up, then walks on the street', () => {
    const from = onRoof(10, { z: 4, yaw: Math.PI });
    const states = play(from, [house], 5, FORWARD);
    const modes = states.map((bird) => bird.mode);
    expect(new Set(modes)).toEqual(new Set(['walking', 'falling']));
    let height = from.y;
    for (const bird of states) {
      expect(bird.y).toBeLessThanOrEqual(height + 1e-9);
      height = bird.y;
    }
    expect(states.at(-1)!).toMatchObject({ mode: 'walking', y: STAND_HEIGHT });
  });
});

describe.each([
  ['house first', [house, chimney]],
  ['chimney first', [chimney, house]],
])('stacked buildings, %s', (_order, buildings) => {
  it('is stopped by a chimney on the roof and can slide around it', () => {
    const blocked = play(onRoof(10, { z: 1 }), buildings, 4, FORWARD).at(-1)!;
    expect(blocked).toMatchObject({ mode: 'walking', y: 10 + STAND_HEIGHT });
    expect(blocked.z).toBeCloseTo(-1.5 + BIRD_RADIUS);
    const around = play(onRoof(10, { x: 0.3, z: -1, yaw: 0.5 }), buildings, 3, FORWARD).at(-1)!;
    expect(around.mode).toBe('walking');
    expect(around.z).toBeLessThan(-2);
  });

  it('ends on the roof after flying into the chimney', () => {
    const states = play({ ...START, x: 0, y: 11, z: 4 }, buildings, 4);
    expect(states.some((bird) => bird.mode === 'falling')).toBe(true);
    expect(states.at(-1)!).toMatchObject({ mode: 'walking' });
    expect(states.at(-1)!.y).toBeCloseTo(10 + STAND_HEIGHT);
  });

  it('steps off the chimney onto the roof', () => {
    const states = play(onRoof(11.5, { z: -2, yaw: Math.PI }), buildings, 2, FORWARD);
    expect(states.some((bird) => bird.mode === 'falling')).toBe(true);
    expect(states.at(-1)!.mode).toBe('walking');
    expect(states.at(-1)!.y).toBeCloseTo(10 + STAND_HEIGHT);
  });

  it('turns away from the chimney to take off', () => {
    const states = play(onRoof(10, { z: -1.2 }), buildings, 2, TAKE_OFF, NOTHING);
    expect(states.at(-1)!.mode).toBe('flying');
    expect(states.some((bird) => bird.mode === 'falling')).toBe(false);
  });
});

describe('low units and narrow gaps', () => {
  it('steps off a 0.1 m unit without a sideways jump', () => {
    const unit: Building = { ...chimney, height: 10.1 };
    const from = onRoof(10.1, { z: -2, yaw: Math.PI });
    const states = play(from, [house, unit], 2, FORWARD);
    let before = from;
    for (const bird of states) {
      expect(Math.hypot(bird.x - before.x, bird.z - before.z)).toBeLessThan(2.6 * STEP);
      before = bird;
    }
    expect(states.at(-1)!.y).toBeCloseTo(10 + STAND_HEIGHT);
  });

  it('does not step up onto a low unit', () => {
    const unit: Building = { ...chimney, height: 10.1 };
    const last = play(onRoof(10, { z: 0 }), [house, unit], 4, FORWARD).at(-1)!;
    expect(last.z).toBeCloseTo(-1.5 + BIRD_RADIUS);
  });

  /** A passage along Z, 0.3 m wide: narrower than the bird. */
  const left: Building = { x: -5.15, z: 0, width: 10, depth: 10, height: 30 };
  const right: Building = { ...left, x: 5.15 };

  it('does not enter a gap narrower than itself', () => {
    const last = play({ ...standing, z: 7 }, [left, right], 5, FORWARD).at(-1)!;
    expect(last.z).toBeGreaterThan(5);
  });

  it.each([0, 0.02, -0.04, 0.1])('rests without jitter in such a gap, %f m off the middle, and walks out', (x) => {
    const settled = play({ ...standing, x }, [left, right], 2);
    const [before, after] = settled.slice(-2) as [BirdState, BirdState];
    expect(after.x).toBe(before.x);
    expect(Math.abs(after.x)).toBeLessThan(0.15);
    for (const heading of [0, 0.2, -0.2]) {
      const out = play({ ...after, yaw: heading }, [left, right], 12, FORWARD).at(-1)!;
      expect(out.z).toBeLessThan(-5);
    }
    expect(play(after, [left, right], 20, BACK).at(-1)!.z).toBeGreaterThan(5);
  });
});

describe('taking off', () => {
  /** Takes off with one press and no other input; returns the states up to one second of flight. */
  function takeOff(from: BirdState, buildings: readonly Building[], turn = 0) {
    const hop: BirdState[] = [];
    let bird = stepBird(from, { ...TAKE_OFF, turn }, STEP, buildings);
    for (; bird.mode !== 'flying' && hop.length < 4 / STEP; bird = stepBird(bird, NOTHING, STEP, buildings)) hop.push(bird);
    if (hop.length === 0 || bird.mode !== 'flying') expect.fail(`no take-off from ${from.x}, ${from.z}: ${bird.mode}`);
    return { hop, launch: bird, flight: [bird, ...play(bird, buildings, 59 * STEP)] };
  }

  it('hops straight up and flies off ahead on an open street', () => {
    const { hop, launch, flight } = takeOff(standing, []);
    expect(hop.every((bird) => bird.mode === 'takingOff' && bird.x === 0 && bird.z === 0)).toBe(true);
    expect(hop.length * STEP).toBeLessThan(0.6);
    expect(launch).toMatchObject({ speed: 5, yaw: 0, launchYaw: 0 });
    expect(launch.y).toBeCloseTo(1.2);
    expect(flight.at(-1)!.speed).toBeGreaterThan(9);
    expect(flight.at(-1)!.y).toBeGreaterThan(1.2);
  });

  it('starts climbing at once when the player holds climb', () => {
    const states = play(standing, [], 2, { ...TAKE_OFF, climb: 1 }, FORWARD);
    expect(states.at(-1)!.y).toBeGreaterThan(5);
  });

  const side: Building = { x: 10, z: 0, width: 10, depth: 40, height: 30 };
  it.each<[string, Partial<BirdState>, readonly Building[]]>([
    ['facing a wall', { z: -9.8 }, [wall]],
    ['with its back to a wall', { z: -9.8, yaw: Math.PI }, [wall]],
    ['along a wall', { z: -9.8, yaw: Math.PI / 2 }, [wall]],
    ['in a corner', { x: 4.8, z: -9.8, yaw: Math.PI / 4 }, [wall, side]],
    ['on a roof', { y: 10 + STAND_HEIGHT, z: -4.9 }, [house]],
    ['on the edge of a roof beside a tower', { y: 10 + STAND_HEIGHT, x: 4.8 }, [house, { ...side, x: 10.1 }]],
  ])('does not crash without input when it starts %s', (_place, from, buildings) => {
    const { flight } = takeOff({ ...standing, ...from }, buildings);
    expect(flight).toHaveLength(60);
    expect(flight.every((bird) => bird.mode === 'flying')).toBe(true);
  });

  /** As high as the tallest one in the city. */
  const block: Building = { x: 0, z: 0, width: 16, depth: 16, height: 30 };
  const crashes = (from: Partial<BirdState>, buildings: readonly Building[]) =>
    takeOff({ ...standing, ...from }, buildings).flight.some((bird) => bird.mode === 'falling');

  it.each([
    [8.0153, 8.2025, 0.571],
    [-7.8829, 8.2016, 4.882],
    [8.2112, 7.7727, 4.487],
  ])('does not clip the corner right beside it, at %f, %f facing %f', (x, z, yaw) => {
    expect(crashes({ x, z, yaw }, [block])).toBe(false);
  });

  it('does not crash without input anywhere around an outer corner', () => {
    const crashed: string[] = [];
    for (let x = 7; x <= 8.8; x += 0.1) {
      for (let z = 7; z <= 8.8; z += 0.1) {
        const at = { ...standing, x: x + 0.0003, z: z + 0.0007 };
        if (gapTo(block, at) < BIRD_RADIUS) continue;
        for (let yaw = 0; yaw < 2 * Math.PI; yaw += 0.1) {
          if (crashes({ ...at, yaw }, [block])) crashed.push(`${at.x}, ${at.z}, ${yaw}`);
        }
      }
    }
    expect(crashed).toEqual([]);
  });

  it('finds a free direction while flush against a flat wall, whatever its heading', () => {
    for (let yaw = 0; yaw < 2 * Math.PI; yaw += 0.05) {
      const { launch, flight } = takeOff({ ...standing, z: 8 + BIRD_RADIUS, yaw }, [block]);
      expect(flight.every((bird) => bird.mode === 'flying')).toBe(true);
      // Away from the wall, and no further round than needed.
      expect(Math.cos(launch.yaw)).toBeLessThan(0);
      expect(Math.abs(launch.yaw - yaw)).toBeLessThan(Math.PI / 2 + Math.PI / 6);
    }
  });

  it('does not crash when it still overlaps the wall it has just dropped beside', () => {
    for (const gap of [0.01, 0.05, 0.1, 0.15]) {
      for (let yaw = 0; yaw < 2 * Math.PI; yaw += 0.1) {
        expect(crashes({ z: 8 + gap, yaw }, [block])).toBe(false);
      }
    }
  });

  it('turns to the side the player steers to, otherwise right', () => {
    const facingWall = { ...standing, z: -9.8 };
    const right = takeOff(facingWall, [wall]).launch.yaw;
    expect(right).toBeGreaterThan(Math.PI / 2);
    expect(takeOff(facingWall, [wall], 1).launch.yaw).toBeCloseTo(right);
    expect(takeOff(facingWall, [wall], -1).launch.yaw).toBeCloseTo(-right);
  });

  it('takes the longest way out when no direction is clear', () => {
    // A yard of 4 x 12 m.
    const yard: Building[] = [
      { x: -7, z: 0, width: 10, depth: 40, height: 30 },
      { x: 7, z: 0, width: 10, depth: 40, height: 30 },
      { x: 0, z: -11, width: 40, depth: 10, height: 30 },
      { x: 0, z: 11, width: 40, depth: 10, height: 30 },
    ];
    const { launch } = takeOff({ ...standing, yaw: Math.PI / 2 }, yard);
    expect(Math.abs(Math.cos(launch.yaw))).toBeGreaterThan(0.9);
  });

  it('needs a new press after landing', () => {
    const falling: BirdState = { ...START, mode: 'falling', speed: 0, y: 1 };
    // One press during the fall; the input reports it for a single step.
    const states = play(falling, [], 3, TAKE_OFF, NOTHING);
    expect(states.at(-1)!.mode).toBe('walking');
    expect(play(states.at(-1)!, [], 1, TAKE_OFF, NOTHING).at(-1)!.mode).toBe('flying');
  });
});

describe('long play', () => {
  it.each([
    ['the city', () => CITY],
    ['the city with everything on its roofs and in its streets', solidsNear],
  ] as const)('never enters a building in %s', (_name, solidsAt) => {
    const seen = new Set<BirdMode>();
    const transitions = new Set<string>();
    for (let seed = 1; seed <= 10; seed++) {
      let state = seed;
      const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
      // Half of the runs begin with a fall onto a roof, because random flights mostly end in the streets.
      const { x, z } = CITY[seed * 10]!;
      let bird: BirdState = seed % 2 ? START : { ...START, mode: 'falling', speed: 0, x: x + 6, y: 32, z: z + 6 };
      let intent = NOTHING;
      for (let step = 0; step < 60 * 90; step++) {
        if (step % 45 === 0) {
          // Around the height of the roofs, and on the ground mostly forward, so that the bird also gets to their edges.
          const walks = bird.mode === 'walking';
          const climb = walks ? Math.sign(random() - 0.1) : bird.y > 25 ? -random() : random() * 2 - 0.5;
          intent = { turn: (random() * 2 - 1) * (walks ? 0.2 : 1), climb, takeOff: false };
        }
        const mode: BirdMode = bird.mode;
        const buildings = solidsAt(bird.x, bird.z);
        bird = stepBird(bird, { ...intent, takeOff: random() < 0.001 }, STEP, buildings);
        seen.add(bird.mode);
        if (mode !== bird.mode) transitions.add(`${mode} > ${bird.mode}`);

        for (const building of buildings) {
          // More than a metre away.
          if (Math.abs(bird.x - building.x) > building.width / 2 + 1 || Math.abs(bird.z - building.z) > building.depth / 2 + 1) continue;
          const over = Math.max(bird.y - building.height, (building.base ?? -Infinity) - bird.y, 0);
          const gap = Math.hypot(gapTo(building, bird), over);
          const enough = bird.mode === 'flying' ? gap >= BIRD_RADIUS - 1e-9 : gap > 0;
          if (!enough) expect.fail(`seed ${seed}, step ${step}, ${bird.mode}: ${gap} m from a building`);
        }
        if (bird.mode === 'walking') {
          const feet = bird.y - STAND_HEIGHT;
          const wallAt = resolveWalls(bird.x, bird.z, feet, BIRD_RADIUS, buildings);
          const overlap = wallAt ? Math.hypot(wallAt.x - bird.x, wallAt.z - bird.z) : 0;
          if (overlap >= BIRD_RADIUS) expect.fail(`seed ${seed}, step ${step}: walks inside a wall`);
        }
      }
    }
    expect(seen).toEqual(new Set(['flying', 'landing', 'falling', 'walking', 'takingOff']));
    const usual = ['flying > falling', 'falling > walking', 'walking > falling', 'walking > takingOff', 'takingOff > flying'];
    expect([...transitions]).toEqual(expect.arrayContaining(usual));
    // So few flights need not contain every way to end a landing; `landing.test.ts` makes sure that each happens.
    const landing = ['flying > landing', 'landing > flying', 'landing > falling', 'landing > walking'];
    expect([...usual, ...landing]).toEqual(expect.arrayContaining([...transitions]));
  }, 30_000);
});
