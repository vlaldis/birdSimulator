import { describe, expect, it } from 'vitest';
import { stepBird } from './bird';
import type { Building } from './city';
import { BIRD_RADIUS, LAND_HEIGHT, STAND_HEIGHT, START, type BirdMode, type BirdState, type BirdIntent } from './flight';
import { groundHeight } from './collision';
import { SOLIDS } from './solids';

const STEP = 1 / 60;
const NOTHING: BirdIntent = { turn: 0, climb: 0, takeOff: false };
const DOWN: BirdIntent = { ...NOTHING, climb: -1 };
const UP: BirdIntent = { ...NOTHING, climb: 1 };

/** Flies level at 14 m/s towards -Z. */
const flying = (y: number, from: Partial<BirdState> = {}): BirdState => ({ ...START, x: 0, y, z: 0, ...from });
const ROOF: Building = { x: 0, z: 0, width: 40, depth: 40, height: 10 };

/** The given state and the one after each step. The intent may depend on the time and the bird. */
function play(
  from: BirdState,
  seconds: number,
  intent: BirdIntent | ((time: number, bird: BirdState) => BirdIntent),
  buildings: readonly Building[] = [],
): BirdState[] {
  const states = [from];
  for (let i = 0; i < Math.round(seconds / STEP); i++) {
    const bird = states.at(-1)!;
    states.push(stepBird(bird, typeof intent === 'function' ? intent(i * STEP, bird) : intent, STEP, buildings));
  }
  return states;
}

const modes = (states: readonly BirdState[]) =>
  states.map(({ mode }) => mode).filter((mode, i, all) => mode !== all[i - 1]);

/** Seconds from getting close to the surface until the bird stands on it. */
function landingTime(states: readonly BirdState[], surface = 0): number {
  const close = states.findIndex(({ y }) => y - surface <= LAND_HEIGHT);
  return (states.findIndex(({ mode }) => mode === 'walking') - close) * STEP;
}

/** Between two neighbours in the list. */
const largestChange = (values: readonly number[]) =>
  values.slice(1).reduce((most, value, i) => Math.max(most, Math.abs(value - values[i]!)), 0);

/** Neither the height nor the speed up or down changes with a jerk. */
function expectSmooth(states: readonly BirdState[], most = 2.5) {
  const climbs = states.slice(1).map(({ y }, i) => (y - states[i]!.y) / STEP);
  expect(largestChange(climbs)).toBeLessThan(most);
}

describe('landing', () => {
  it.each([1, 2, 3, 5, 20, 60])('puts a bird that holds down from %f m on its feet', (y) => {
    const states = play(flying(y), 12, DOWN);
    expect(modes(states)).toEqual(['flying', 'landing', 'walking']);
    expect(states.at(-1)!.y).toBe(STAND_HEIGHT);
    expect(states.at(-1)!.speed).toBeCloseTo(0);
    expect(landingTime(states)).toBeLessThanOrEqual(1.5);
  });

  it('lands from the fastest dive, slow at the touchdown', () => {
    const states = play(flying(12, { pitch: -0.75, speed: 22 }), 4, DOWN);
    expect(modes(states)).toEqual(['flying', 'landing', 'walking']);
    expect(landingTime(states)).toBeLessThanOrEqual(1.5);
    const touchdown = states.find(({ mode }) => mode === 'walking')!;
    expect(touchdown.speed).toBeLessThan(3);
    const before = states[states.indexOf(touchdown) - 1]!;
    expect(before.speed * Math.sin(before.pitch)).toBeGreaterThan(-1.5);
  });

  it('lands on a roof and on a large roof unit in the same way as on the street', () => {
    const unit: Building = { x: 0, z: 0, width: 20, depth: 30, height: 12 };
    for (const [surface, buildings] of [[10, [ROOF]], [12, [ROOF, unit]]] as const) {
      const states = play(flying(surface + 3, { z: 10 }), 4, DOWN, buildings);
      expect(modes(states)).toEqual(['flying', 'landing', 'walking']);
      expect(states.at(-1)!.y).toBe(surface + STAND_HEIGHT);
      expect(landingTime(states, surface)).toBeLessThanOrEqual(1.5);
    }
  });

  it('lands with a mouse that centres itself after one clear push, and with a stick held most of the way', () => {
    const mouse = (time: number) => ({ ...NOTHING, climb: -Math.exp(-time / 0.8) });
    expect(play(flying(1), 3, mouse).at(-1)!.mode).toBe('walking');
    expect(play(flying(1), 3, { ...NOTHING, climb: -0.5 }).at(-1)!.mode).toBe('walking');
  });

  it('skims 1 m above the street and the roofs while steering slightly down', () => {
    for (const climb of [0, -0.2, -0.49]) {
      for (const [surface, buildings] of [[0, []], [10, [{ ...ROOF, depth: 1000 }]]] as const) {
        const states = play(flying(surface + 2), 20, { ...NOTHING, climb }, buildings);
        expect(modes(states)).toEqual(['flying']);
        expect(Math.min(...states.map(({ y }) => y))).toBeGreaterThan(surface + 0.99);
      }
    }
  });

  it('does not land after a tap on the key', () => {
    const states = play(flying(1), 4, (time) => (time < 0.2 ? DOWN : NOTHING));
    expect(states.at(-1)!.mode).toBe('flying');
    expect(states.at(-1)!.y).toBeCloseTo(1, 1);
  });

  it.each([NOTHING, UP])('flies on without a jerk when called off at any moment, climb $climb', (then) => {
    for (let held = 0.05; held < 1.2; held += 0.05) {
      const states = play(flying(3), 6, (time) => (time < held ? DOWN : then));
      if (modes(states).includes('walking')) {
        expect(held).toBeGreaterThan(0.8);
        continue;
      }
      expect(states.at(-1)!.mode).toBe('flying');
      expectSmooth(states);
      expect(largestChange(states.map(({ speed }) => speed))).toBeLessThan(0.8);
      expect(states.at(-1)!.y).toBeGreaterThan(0.9);
    }
  });

  it('meets the edge of a roof without a jerk, arriving over it and leaving it', () => {
    const edge: Building = { ...ROOF, z: -30 };
    for (const [climb, heights] of [[0, [10.5, 11, 12]], [-0.45, [12, 13, 14]]] as const) {
      for (const y of heights) {
        const states = play(flying(y), 5, { ...NOTHING, climb }, [edge]);
        expect(modes(states)).toEqual(['flying']);
        expectSmooth(states, 1);
      }
    }
  });

  it('flies on when the landing runs past the edge of a roof, and lands on the street', () => {
    const states = play(flying(11, { z: -18 }), 10, DOWN, [ROOF]);
    expect(modes(states)).toEqual(['flying', 'landing', 'flying', 'landing', 'walking']);
    expect(states.at(-1)!.y).toBe(STAND_HEIGHT);
  });

  it.each([0, 0.2, 0.4])('lands on the street after a take-off from a roof with down pressed %f s later', (pressed) => {
    const roof: Building = { ...ROOF, height: 12 };
    const from: BirdState = { ...START, mode: 'walking', x: 0, y: 12 + STAND_HEIGHT, z: -15, speed: 0 };
    const states = play(from, 12, (time) => ({ ...(time < pressed ? NOTHING : DOWN), takeOff: time === 0 }), [roof]);
    expect(modes(states)).toEqual(['walking', 'takingOff', 'flying', 'landing', 'walking']);
    expect(states.at(-1)!.y).toBe(STAND_HEIGHT);
  });

  it('brakes over several steps when it lands just before an edge', () => {
    const roof: Building = { x: 0, z: 0, width: 16, depth: 16, height: 10 };
    let stops = 0;
    for (let z = -1; z > -4; z -= 0.02) {
      const states = play(flying(12, { z, pitch: -0.5, speed: 20 }), 4, DOWN, [roof]);
      expect(modes(states), `from ${z}`).not.toContain('falling');
      const lost = states.slice(1).map((bird, i) => (states[i]!.mode === 'walking' ? states[i]!.speed - bird.speed : 0));
      expect(Math.max(...lost), `from ${z}`).toBeLessThan(1.5);
      if (states.at(-1)!.y > 10 && states.at(-1)!.z < -7.7) stops++;
    }
    expect(stops).toBeGreaterThan(3);
  });

  it('never stands still for a step when a landing is called off or runs past an edge', () => {
    const calledOff = play(flying(3), 4, (time) => (time < 0.4 ? DOWN : NOTHING));
    const overrun = play(flying(11, { z: -18 }), 3, DOWN, [ROOF]);
    for (const states of [calledOff, overrun]) {
      expect(modes(states).slice(0, 3)).toEqual(['flying', 'landing', 'flying']);
      states.slice(1).forEach((bird, i) => {
        const before = states[i]!;
        if (bird.mode === 'walking') return;
        const forward = Math.hypot(bird.x - before.x, bird.z - before.z) / STEP;
        expect(forward, `step ${i}`).toBeCloseTo(bird.speed * Math.cos(bird.pitch), 6);
        expect((bird.y - before.y) / STEP, `step ${i}`).toBeCloseTo(bird.speed * Math.sin(bird.pitch), 6);
      });
    }
  });

  it('does not clip the edge of a roof that the landing just runs past', () => {
    const roof: Building = { x: 0, z: 0, width: 16, depth: 16, height: 10 };
    for (let z = -2; z > -8; z -= 0.05) {
      for (const y of [10.6, 11.4, 12.2, 13]) {
        expect(modes(play(flying(y, { z }), 2.5, DOWN, [roof])), `y ${y}, z ${z}`).not.toContain('falling');
        // Almost along the edge.
        const along = flying(y, { x: z, z: 7.6, yaw: Math.PI / 2 + 0.05 });
        expect(modes(play(along, 2.5, DOWN, [roof])), `y ${y}, x ${z}`).not.toContain('falling');
      }
    }
    const inCity = flying(20.29, { x: -41.37, z: 166.95, yaw: 5.202 });
    expect(modes(play(inCity, 3, DOWN, SOLIDS))).not.toContain('falling');
  });

  it('stays on the roof when it comes to rest at the edge', () => {
    const states = play({ ...START, mode: 'walking', x: 0, y: 10 + STAND_HEIGHT, z: -19.8, speed: 4, holdsDown: true }, 1, DOWN, [ROOF]);
    expect(states.at(-1)).toMatchObject({ mode: 'walking', speed: 0 });
  });

  it('never stands at a speed that a walking bird cannot brake, also on a roof that appears right below', () => {
    const edge: Building = { ...ROOF, z: -24 };
    for (let y = 9.9; y < 12.5; y += 0.02) {
      const states = play(flying(y, { mode: 'landing', pitch: -0.2 }), 4, DOWN, [edge]);
      const touchdown = states.find(({ mode }, i) => mode === 'walking' && states[i - 1]!.mode === 'landing');
      if (touchdown) expect(touchdown.speed, `from ${y} m`).toBeLessThanOrEqual(4);
    }
  });

  it('falls after a fast hit from the side and slides along a wall it only brushes', () => {
    const wall: Building = { x: 0, z: -8, width: 40, depth: 10, height: 30 };
    const hit = play(flying(2.5), 4, DOWN, [wall]);
    expect(modes(hit)).toEqual(['flying', 'landing', 'falling', 'walking']);
    const along = play(flying(2, { z: -2.7, yaw: Math.PI / 2 - 0.05 }), 4, DOWN, [wall]);
    expect(modes(along)).toEqual(['flying', 'landing', 'walking']);
  });

  it('falls after hitting a chimney on the roof', () => {
    const chimney: Building = { x: 0, z: -3.5, width: 1, depth: 1, height: 14 };
    expect(modes(play(flying(11.5), 4, DOWN, [ROOF, chimney]))).toEqual(['flying', 'landing', 'falling', 'walking']);
  });

  it('falls after hitting a roof at full speed, but not after a soft touch', () => {
    const touch = (y: number, pitch: number) => modes(play(flying(y, { pitch, speed: 22 }), 3, DOWN, [ROOF]));
    expect(touch(10.3, -0.75)).toEqual(['flying', 'falling', 'walking']);
    expect(touch(10.8, -0.75)).toEqual(['flying', 'landing', 'falling', 'walking']);
    expect(touch(10.3, -0.2)).toEqual(['flying', 'landing', 'walking']);
  });

  it('stands still until down is released, and then walks back', () => {
    const landed = play(flying(1), 4, DOWN).at(-1)!;
    expect(landed).toMatchObject({ mode: 'walking', holdsDown: true });
    const waiting = play(landed, 2, DOWN).at(-1)!;
    expect(Math.hypot(waiting.x - landed.x, waiting.z - landed.z)).toBeLessThan(0.01);
    const released = play(waiting, STEP, NOTHING).at(-1)!;
    expect(play(released, 1, DOWN).at(-1)!.speed).toBeCloseTo(-0.4, 1);
  });

  it('walks forward and takes off at once after a landing', () => {
    const landed = play(flying(1), 4, DOWN).at(-1)!;
    expect(play(landed, 1, UP).at(-1)!.speed).toBeCloseTo(1, 1);
    const off = play(landed, 2, (time) => ({ ...NOTHING, takeOff: time === 0 }));
    expect(modes(off)).toEqual(['walking', 'takingOff', 'flying']);
    expect(off.at(-1)!.holdsDown).toBe(false);
  });

  it('does not land again after a take-off until down has been released', () => {
    const landed = play(flying(1), 4, DOWN).at(-1)!;
    const held = play(landed, 6, (time) => ({ ...DOWN, takeOff: time === 0 }));
    expect(modes(held)).toEqual(['walking', 'takingOff', 'flying']);
    const again = play(play(held.at(-1)!, STEP, NOTHING).at(-1)!, 3, DOWN);
    expect(modes(again)).toEqual(['flying', 'landing', 'walking']);
  });
});

/** Distance from the centre of the bird to the nearest building; 0 inside. */
function gapAround({ x, y, z }: BirdState): number {
  let least = Infinity;
  for (const { x: atX, z: atZ, width, depth, height, base = -Infinity } of SOLIDS) {
    const sideX = Math.max(Math.abs(x - atX) - width / 2, 0);
    const sideZ = Math.max(Math.abs(z - atZ) - depth / 2, 0);
    const above = Math.max(y - height, base - y, 0);
    least = Math.min(least, sideX * sideX + above * above + sideZ * sideZ);
  }
  return Math.sqrt(least);
}

describe('random landings in the city', () => {
  it('never end in a building or get stuck, and move without jumps', () => {
    const seen: Record<string, number> = {};
    let longest = 0;
    for (let seed = 1; seed <= 120; seed++) {
      let state = seed * 7919;
      const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
      random();
      const house = SOLIDS[Math.floor(random() * SOLIDS.length)]!;
      // Around and above a building or a roof unit, down to just above the surface, in any direction.
      let bird = flying(0, {
        x: house.x + (random() - 0.5) * (house.width + 12),
        z: house.z + (random() - 0.5) * (house.depth + 12),
        y: random() < 0.5 ? house.height + 0.3 + random() * 4 : 1 + random() * 25,
        yaw: random() * 7,
        pitch: -random() * 0.75,
        speed: 5 + random() * 17,
      });
      if (gapAround(bird) < BIRD_RADIUS || bird.y < groundHeight(bird.x, bird.z, SOLIDS) + BIRD_RADIUS) continue;
      // Most players hold down to the end, the others change their mind.
      const steady = random() < 0.6;
      let intent: BirdIntent = { ...DOWN, turn: random() < 0.5 ? 0 : random() * 2 - 1 };
      let inMode = 0;
      for (let step = 0; step < 60 * 8; step++) {
        if (!steady && step % 20 === 0) intent = { ...NOTHING, turn: random() * 2 - 1, climb: random() < 0.6 ? -1 : random() * 2 - 1 };
        const before = bird;
        bird = stepBird(before, intent, STEP, SOLIDS);
        const at = `seed ${seed}, step ${step}, ${before.mode} > ${bird.mode}`;
        const gap = gapAround(bird);
        if (gap < (bird.mode === 'flying' ? BIRD_RADIUS - 1e-9 : 1e-9)) expect.fail(`${at}: ${gap} m from a building`);
        const fastest = Math.max(before.speed, bird.speed, Math.hypot(before.vx, before.vy, before.vz)) + 2.5;
        const moved = Math.hypot(bird.x - before.x, bird.y - before.y, bird.z - before.z);
        if (bird.mode !== 'falling' && moved > fastest * STEP) expect.fail(`${at}: jumps ${moved} m`);
        if (before.mode === 'flying' && bird.mode === 'flying' && Math.abs(bird.pitch - before.pitch) > 0.2) {
          expect.fail(`${at}: the pitch jumps from ${before.pitch} to ${bird.pitch}`);
        }
        inMode = bird.mode === before.mode ? inMode + 1 : 0;
        if (steady && bird.mode === 'landing') longest = Math.max(longest, inMode * STEP);
        if (bird.mode !== before.mode) {
          const change = `${before.mode} > ${bird.mode}`;
          seen[change] = (seen[change] ?? 0) + 1;
        }
      }
      const ended: BirdMode = bird.mode;
      if (steady && (ended === 'flying' || ended === 'landing')) expect.fail(`seed ${seed}: still ${ended} at ${bird.x}, ${bird.y}, ${bird.z}`);
    }
    expect(longest).toBeLessThan(2);
    for (const change of ['flying > landing', 'landing > walking', 'landing > flying', 'landing > falling']) {
      expect(seen[change], change).toBeGreaterThan(2);
    }
  }, 30_000);
});
