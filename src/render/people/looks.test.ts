import { describe, expect, it } from 'vitest';
import { hasOption, lookOf, type Option } from './looks';

const looks = Array.from({ length: 2000 }, (_, i) => lookOf(i * 1_000_003));
const share = (option: Option) => looks.filter((look) => hasOption(look, option)).length / looks.length;

describe('lookOf', () => {
  it('always gives the same appearance for the same number', () => {
    expect(lookOf(123456)).toEqual(lookOf(123456));
  });

  it('gives neighbouring numbers different appearances', () => {
    expect(new Set(Array.from({ length: 100 }, (_, i) => JSON.stringify(lookOf(i)))).size).toBe(100);
  });

  it('uses every option, and none for everybody', () => {
    for (const option of ['hair', 'longHair', 'bun', 'curls', 'visor', 'brim', 'bobble', 'headscarf', 'skirt', 'backpack', 'handbag', 'beard', 'shortSleeves', 'bareLegs', 'openJacket'] as const) {
      expect(share(option), option).toBeGreaterThan(0.02);
      expect(share(option), option).toBeLessThan(0.9);
    }
  });

  it('never combines parts that would poke through each other', () => {
    for (const look of looks) {
      const worn = (...options: Option[]) => options.filter((option) => hasOption(look, option)).length;
      expect(worn('headscarf', 'crown')).toBeLessThan(2);
      expect(worn('hair', 'curls', 'headscarf')).toBeLessThan(2);
      expect(worn('crown', 'bun', 'curls')).toBeLessThan(2);
      expect(worn('visor', 'brim', 'bobble')).toBe(worn('crown'));
    }
  });

  it('varies the build within what the model can take', () => {
    const builds = looks.map(({ build }) => build);
    expect(Math.min(...builds)).toBeGreaterThan(0.85);
    expect(Math.max(...builds)).toBeLessThan(1.31);
    expect(Math.max(...builds) - Math.min(...builds)).toBeGreaterThan(0.3);
  });
});
