import { describe, expect, it } from 'vitest';
import { bestText, lastPlayedText, memoryOnlyText, nameOf, privacyText } from './profile-text';

describe('lastPlayedText', () => {
  const now = new Date(2026, 9, 20, 0, 30);
  const daysAgo = (days: number, hour = 23) => new Date(2026, 9, 20 - days, hour).toISOString();

  it.each([
    [0, 'today'],
    [1, 'yesterday'],
    [3, '3 days ago'],
    [6, '6 days ago'],
    [7, 'last week'],
    [29, '4 weeks ago'],
    [30, 'last month'],
    [200, '6 months ago'],
    [400, 'last year'],
  ])('says how long ago %i days are', (days, text) => {
    expect(lastPlayedText(daysAgo(days, days ? 23 : 0), now)).toBe(text);
  });

  it('says "today" when the clock was set back', () => {
    expect(lastPlayedText(daysAgo(-5), now)).toBe('today');
  });

  it('knows a player who has not played', () => {
    expect(lastPlayedText(null, now)).toBe('not played yet');
  });
});

describe('bestText', () => {
  it('leaves out what is not worth telling', () => {
    expect(bestText({ hits: 0, streak: 0, pecks: 0 })).toBe('No hits yet');
    expect(bestText({ hits: 1, streak: 1, pecks: 0 })).toBe('Best: 1 hit');
    expect(bestText({ hits: 12, streak: 5, pecks: 0 })).toBe('Best: 12 hits, 5 in a row');
    expect(bestText({ hits: 34, streak: 9, pecks: 12 })).toBe('Best: 34 hits, 9 in a row, 12 pecks');
    expect(bestText({ hits: 1, streak: 1, pecks: 1 })).toBe('Best: 1 hit, 1 peck');
    expect(bestText({ hits: 0, streak: 0, pecks: 2 })).toBe('Best: 2 pecks');
  });
});

it('shows the key of a record that cannot be read', () => {
  expect(nameOf({ key: 'anna', state: 'damaged' })).toBe('anna');
});

it('says where the players are stored', () => {
  expect(privacyText(false)).toBe(
    'There is no password. Names only keep players on this device apart: anyone using this browser can open or delete any player. Everything stays in this browser, and clearing its data deletes it.',
  );
  expect(privacyText(true)).toBe(
    'There is no password. Names only keep players on this device apart: anyone using this computer can open or delete any player. Everything stays on this computer.',
  );
  expect(memoryOnlyText(false)).toContain('This browser does not let the game store anything.');
  expect(privacyText(true) + memoryOnlyText(true)).not.toMatch(/browser|page/);
});
