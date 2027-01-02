import { describe, expect, it } from 'vitest';
import { checkName, createProfile, improveBest, isPossibleKey, parseProfile, type Profile } from './profile';

const keyOf = (input: string) => {
  const check = checkName(input);
  return check.ok ? check.key : check.reason;
};

describe('checkName', () => {
  it('removes outer and repeated spaces', () => {
    expect(checkName('  Anna \t  Mária ')).toEqual({ ok: true, name: 'Anna Mária', key: 'anna mária' });
  });

  it('ignores case, but not accents', () => {
    expect(keyOf('ANNA')).toBe(keyOf('anna'));
    expect(keyOf('JOŽKO')).toBe(keyOf('Jožko'));
    expect(keyOf('Jožko')).not.toBe(keyOf('Jozko'));
  });

  it('takes a letter and its accent typed apart for one letter', () => {
    expect(checkName('Joz\u030cko')).toEqual(checkName('Jožko'));
    expect(checkName('z\u030c'.repeat(20)).ok).toBe(true);
  });

  it.each(['Ľuboš Čížek', "O'Neil", 'a.b_c-d', '7', '李雷', 'Ωμέγα', 'Иван', 'हिन्दी', 'x'])('allows %s', (name) => {
    expect(checkName(name)).toMatchObject({ ok: true, name });
  });

  it.each(['<b>', 'a/b', 'a@b', '🦜', 'a\u0000b', 'a\u200bb', '\u030c', 'a,b'])('refuses %j', (name) => {
    expect(keyOf(name)).toBe('characters');
  });

  it('wants 1 to 20 characters, counted after tidying up', () => {
    for (const input of ['', '   ', '\n']) expect(keyOf(input)).toBe('empty');
    expect(checkName(` ${'a'.repeat(20)} `).ok).toBe(true);
    expect(keyOf('a'.repeat(21))).toBe('too-long');
    // Each of these letters takes two units of a JavaScript string.
    expect(checkName('𠮷'.repeat(20)).ok).toBe(true);
    expect(keyOf('𠮷'.repeat(21))).toBe('too-long');
  });
});

it('knows which keys a player can have', () => {
  expect(['anna', 'jožko', 'anna mária'].every(isPossibleKey)).toBe(true);
  expect(['x<y', 'Anna', ' anna', '', 'a'.repeat(21)].some(isPossibleKey)).toBe(false);
});

describe('parseProfile', () => {
  const anna: Profile = { version: 1, name: 'Anna', lastPlayed: '2027-01-02T10:00:00.000Z', best: { hits: 7, streak: 3, pecks: 5 } };
  const read = (data: unknown) => parseProfile('anna', JSON.stringify(data));

  it('reads what was stored', () => {
    expect(read(anna)).toEqual({ key: 'anna', state: 'ok', profile: anna });
    expect(read(createProfile('Anna'))).toMatchObject({ state: 'ok', profile: { lastPlayed: null } });
  });

  it('reads a record from before pecks were counted as 0, and keeps the rest', () => {
    const old = { ...anna, best: { hits: 7, streak: 3 } };
    expect(read(old)).toEqual({ key: 'anna', state: 'ok', profile: { ...anna, best: { ...anna.best, pecks: 0 } } });
  });

  it('drops what it does not know', () => {
    expect(read({ ...anna, more: 1 })).toEqual({ key: 'anna', state: 'ok', profile: anna });
  });

  it.each(['', '{', 'null', '5', '[]', '{}'])('reports %j as damaged', (text) => {
    expect(parseProfile('anna', text)).toEqual({ key: 'anna', state: 'damaged' });
  });

  it.each<[string, object]>([
    ['another name', { name: 'Eva' }],
    ['an invalid name', { name: '<b>' }],
    ['a name that is not tidy', { name: ' Anna' }],
    ['no name', { name: undefined }],
    ['an invalid date', { lastPlayed: 'yesterday' }],
    ['a number for a date', { lastPlayed: 5 }],
    ['no date', { lastPlayed: undefined }],
    ['no best result', { best: undefined }],
    ['negative hits', { best: { hits: -1, streak: 0 } }],
    ['half a hit', { best: { hits: 1.5, streak: 0 } }],
    ['a text for the streak', { best: { hits: 1, streak: '1' } }],
    ['no number of pecks', { best: { hits: 1, streak: 1, pecks: null } }],
    ['negative pecks', { best: { hits: 1, streak: 1, pecks: -1 } }],
    ['an older version than the first', { version: 0 }],
    ['a text for the version', { version: '2' }],
  ])('reports %s as damaged', (_, change) => {
    expect(read({ ...anna, ...change })).toEqual({ key: 'anna', state: 'damaged' });
  });

  it('recognises a newer version, whatever else is in it', () => {
    expect(read({ version: 2 })).toEqual({ key: 'anna', state: 'newer' });
  });
});

describe('improveBest', () => {
  const best = { hits: 5, streak: 3, pecks: 2 };

  it('takes the better of each value', () => {
    expect(improveBest(best, { hits: 6, bestStreak: 1, pecks: 0 })).toEqual({ hits: 6, streak: 3, pecks: 2 });
    expect(improveBest(best, { hits: 4, bestStreak: 4, pecks: 2 })).toEqual({ hits: 5, streak: 4, pecks: 2 });
    expect(improveBest(best, { hits: 0, bestStreak: 0, pecks: 3 })).toEqual({ hits: 5, streak: 3, pecks: 3 });
  });

  it('returns the same object when nothing improved', () => {
    expect(improveBest(best, { hits: 5, bestStreak: 3, pecks: 2 })).toBe(best);
    expect(improveBest(best, { hits: 0, bestStreak: 0, pecks: 0 })).toBe(best);
  });
});
