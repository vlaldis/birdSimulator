/** Players by name. Pure: no browser, no clock. */

/** The name in the form that tells players apart: NFC, trimmed, single spaces, lower case. */
export type ProfileKey = string;

/** The best of all games, each value on its own. */
export interface BestResult {
  /** Most people hit in one game. */
  hits: number;
  /** Most hits in a row. */
  streak: number;
  /** Most people pecked in one game. Missing in records from before they were counted, which reads as 0. */
  pecks: number;
}

export interface Profile {
  version: 1;
  /** As the player wrote it, without outer and repeated spaces. */
  name: string;
  /** ISO date, or null before the first game. */
  lastPlayed: string | null;
  best: BestResult;
}

export type NameCheck =
  | { ok: true; name: string; key: ProfileKey }
  | { ok: false; reason: 'empty' | 'too-long' | 'characters' };

/** A stored player. Only the key of one that cannot be read is known; show it in place of the name. */
export type ProfileEntry =
  | { key: ProfileKey; state: 'ok'; profile: Profile }
  | { key: ProfileKey; state: 'damaged' | 'newer' };

export const MAX_NAME_LENGTH = 20;

const VERSION = 1;
/** Some alphabets write vowels as marks on the letter before, so marks count as letters, but not at the start. */
const ALLOWED = /^(?!\p{M})[\p{L}\p{M}\p{Nd} ._'-]+$/u;

const toKey = (name: string): ProfileKey => name.toLowerCase().normalize('NFC');

/** Tidies up what the player typed and says whether it can be a name. */
export function checkName(input: string): NameCheck {
  const name = input.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!name) return { ok: false, reason: 'empty' };
  if (!ALLOWED.test(name)) return { ok: false, reason: 'characters' };
  // `length` would count some letters twice.
  if ([...name].length > MAX_NAME_LENGTH) return { ok: false, reason: 'too-long' };
  return { ok: true, name, key: toKey(name) };
}

/** Whether a player with this key can exist. Anything can stand in the storage. */
export function isPossibleKey(key: string): boolean {
  const check = checkName(key);
  return check.ok && check.key === key;
}

export const createProfile = (name: string): Profile => ({
  version: VERSION,
  name,
  lastPlayed: null,
  best: { hits: 0, streak: 0, pecks: 0 },
});

const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** Reads a stored record. Anything that this version could not have written is damaged. */
export function parseProfile(key: ProfileKey, text: string): ProfileEntry {
  const damaged: ProfileEntry = { key, state: 'damaged' };
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return damaged;
  }
  if (!isObject(data)) return damaged;
  const { version, name, lastPlayed, best } = data;
  if (Number.isSafeInteger(version) && (version as number) > VERSION) return { key, state: 'newer' };
  if (version !== VERSION || typeof name !== 'string' || !isObject(best)) return damaged;
  const check = checkName(name);
  if (!check.ok || check.name !== name || check.key !== key) return damaged;
  if (lastPlayed !== null && (typeof lastPlayed !== 'string' || Number.isNaN(Date.parse(lastPlayed)))) return damaged;
  const { hits, streak, pecks = 0 } = best;
  if (!isCount(hits) || !isCount(streak) || !isCount(pecks)) return damaged;
  return { key, state: 'ok', profile: { version, name, lastPlayed, best: { hits, streak, pecks } } };
}

/** What counts of one game. */
export interface GameResult {
  readonly hits: number;
  readonly bestStreak: number;
  readonly pecks: number;
}

/** Returns `best` itself when this game did not improve it. */
export function improveBest(best: BestResult, { hits, bestStreak, pecks }: GameResult): BestResult {
  if (hits <= best.hits && bestStreak <= best.streak && pecks <= best.pecks) return best;
  return {
    hits: Math.max(best.hits, hits),
    streak: Math.max(best.streak, bestStreak),
    pecks: Math.max(best.pecks, pecks),
  };
}
