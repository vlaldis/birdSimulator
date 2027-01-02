import type { NameCheck, BestResult, ProfileEntry } from '../profiles/profile';

/** Words of the player screen. */

export const DAMAGED_TEXT = 'The saved results are damaged. They are set aside, and this player starts with empty results.';
/** Nothing can be stored. The desktop window does not look like a browser to its player, so the words differ. */
export const memoryOnlyText = (desktop: boolean) =>
  desktop
    ? 'This computer does not let the game store anything. Your player will be gone when you close the game.'
    : 'This browser does not let the game store anything. Your player will be gone when you close the page.';

export const NAME_PROBLEMS: Record<Extract<NameCheck, { ok: false }>['reason'], string> = {
  empty: 'Type a name first.',
  'too-long': 'A name can have at most 20 characters.',
  // Joined by hard spaces, so that a narrow window does not tear the signs apart.
  characters: "Use only letters, digits, spaces and .\u00a0_\u00a0'\u00a0-",
};

export const privacyText = (desktop: boolean) =>
  'There is no password. Names only keep players on this device apart: ' +
  (desktop
    ? 'anyone using this computer can open or delete any player. Everything stays on this computer.'
    : 'anyone using this browser can open or delete any player. Everything stays in this browser, and clearing its data deletes it.');

export const deleteText = (name: string) => `Delete ${name} and all their results? This cannot be undone.`;

/** The name of a record that cannot be read is not known, only its key. */
export const nameOf = (entry: ProfileEntry) => (entry.state === 'ok' ? entry.profile.name : entry.key);

const count = (number: number, word: string) => `${number} ${word}${number === 1 ? '' : 's'}`;

/** Leaves out what is not worth telling. */
export function bestText({ hits, streak, pecks }: BestResult): string {
  const parts: string[] = [];
  if (hits > 0) parts.push(count(hits, 'hit'));
  if (streak > 1) parts.push(`${streak} in a row`);
  if (pecks > 0) parts.push(count(pecks, 'peck'));
  return parts.length ? `Best: ${parts.join(', ')}` : 'No hits yet';
}

const DAY = 24 * 60 * 60 * 1000;
/** With `auto` it says "yesterday" instead of "1 day ago". */
const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

/** Counts days of the calendar where the player is, so that last evening is "yesterday". */
export function lastPlayedText(lastPlayed: string | null, now: Date): string {
  if (lastPlayed === null) return 'not played yet';
  const then = new Date(lastPlayed);
  const start = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  // Rounded, because a day on which the clocks change is an hour shorter or longer. A clock can also be set back.
  const days = Math.max(0, Math.round((start(now) - start(then)) / DAY));
  if (days < 7) return relative.format(-days, 'day');
  if (days < 30) return relative.format(-Math.floor(days / 7), 'week');
  if (days < 365) return relative.format(-Math.floor(days / 30), 'month');
  return relative.format(-Math.floor(days / 365), 'year');
}
