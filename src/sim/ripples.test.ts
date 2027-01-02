import { describe, expect, it } from 'vitest';
import { stepBird } from './bird';
import { BRIDGE, CHANNEL, FLOATING, LEVEL } from './channel.fixture';
import { STAND_HEIGHT, type BirdIntent, type BirdState } from './flight';
import { addRipple, MAX_RIPPLES, RIPPLE_LIFETIME, rippleUnderBird, stepRipples } from './ripples';
import type { StreetLife } from './street-life';

const STEP = 1 / 60;
const createLife = (): StreetLife => ({ random: { seed: 1 }, people: [], drops: [], splats: [], ripples: [], nextId: 5 });

describe('ripples', () => {
  it('fade after their time', () => {
    const life = createLife();
    addRipple(life, 1, LEVEL, 2, 1);
    expect(life).toMatchObject({ ripples: [{ id: 5, x: 1, y: LEVEL, z: 2, size: 1, age: 0 }], nextId: 6 });
    stepRipples(life, RIPPLE_LIFETIME - 0.01);
    expect(life.ripples).toHaveLength(1);
    stepRipples(life, 0.01);
    expect(life.ripples).toHaveLength(0);
  });

  it('make room for new ones, the oldest first', () => {
    const life = createLife();
    for (let i = 0; i < MAX_RIPPLES + 2; i++) addRipple(life, i, LEVEL, 0, 1);
    expect(life.ripples.map(({ x }) => x)).toEqual(Array.from({ length: MAX_RIPPLES }, (_, i) => i + 2));
  });
});

describe('a bird', () => {
  /** Ripples after playing for some seconds. */
  const ripplesOf = (from: BirdState, intent: Partial<BirdIntent>, seconds = 4) => {
    const life = createLife();
    let bird = from;
    for (let i = 0; i < seconds / STEP; i++) {
      const before = bird;
      bird = stepBird(bird, { turn: 0, climb: 0, takeOff: false, ...intent }, STEP, CHANNEL);
      rippleUnderBird(life, before, bird, CHANNEL);
    }
    expect(bird.mode).toBe('walking');
    return life.ripples;
  };

  it('makes one ripple when it lands on water', () => {
    const flying: BirdState = { ...FLOATING, mode: 'flying', y: 1, speed: 14 };
    const ripples = ripplesOf(flying, { climb: -1 });
    expect(ripples).toHaveLength(1);
    expect(ripples[0]).toMatchObject({ size: 1 });
    expect(ripples[0]!.y).toBeCloseTo(LEVEL, 9);
  });

  it('makes one when it walks off a bridge into the water', () => {
    expect(ripplesOf({ ...FLOATING, x: BRIDGE - 0.5, y: STAND_HEIGHT, z: 4 }, { climb: 1 })).toHaveLength(1);
  });

  it('makes none while it floats, or when it lands on a bridge', () => {
    expect(ripplesOf(FLOATING, { climb: 1 })).toHaveLength(0);
    expect(ripplesOf({ ...FLOATING, mode: 'flying', x: -5, y: 1, speed: 8 }, { climb: -1 })).toHaveLength(0);
  });
});
