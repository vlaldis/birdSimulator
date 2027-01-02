import { lockProfile } from './lock';
import { checkName, createProfile, improveBest, isPossibleKey, type ProfileEntry, type ProfileKey } from './profile';
import {
  alreadyPlaying,
  IMPOSSIBLE_NAME,
  newerMeanwhile,
  newerText,
  noRoom,
  notDeleted,
  unreadableText,
} from './problems';
import type { ProfileChoice } from './screen';
import type { ProfileStore } from './store';

/** A player whom this window has opened. */
export interface Session {
  readonly key: ProfileKey;
  readonly name: string;
  /** What the player should know from the start, such as results that could not be read. */
  readonly notes: readonly string[];
  /** Stores the result if it is a new best one. `failed` is called once, when it cannot be stored. */
  saveBest(score: { hits: number; bestStreak: number }, failed: (note: string) => void): void;
}

export interface Players {
  readonly store: ProfileStore;
  /** In the desktop window the words differ. */
  readonly desktop: boolean;
  readonly lock?: typeof lockProfile;
}

/** Locks a player and reads the record, which another window may have changed until it gave the player up. */
async function take(
  { store, desktop, lock = lockProfile }: Players,
  { key, name }: ProfileChoice,
): Promise<{ release: () => void; entry: ProfileEntry | null } | { problem: string }> {
  const release = await lock(key);
  if (!release) return { problem: alreadyPlaying(name) };
  let problem: string;
  try {
    const entry = await store.get(key);
    if (entry?.state !== 'newer') return { release, entry };
    problem = newerText(desktop);
  } catch {
    problem = unreadableText(desktop);
  }
  release();
  return { problem };
}

const isImpossible = (entry: ProfileEntry | null) => entry?.state === 'damaged' && !isPossibleKey(entry.key);

/** Why this player could not be opened now, or null. */
export async function findProblem(players: Players, choice: ProfileChoice): Promise<string | null> {
  const taken = await take(players, choice);
  if ('problem' in taken) return taken.problem;
  taken.release();
  return isImpossible(taken.entry) ? IMPOSSIBLE_NAME : null;
}

/** Opens the chosen player, or says why that is not possible. */
export async function openSession(
  players: Players,
  choice: ProfileChoice,
  now: Date,
): Promise<Session | { problem: string }> {
  const { store } = players;
  const { key, name } = choice;
  const taken = await take(players, choice);
  if ('problem' in taken) return taken;
  const { entry } = taken;
  if (isImpossible(entry)) {
    taken.release();
    return { problem: IMPOSSIBLE_NAME };
  }
  const notes: string[] = [];
  const profile = { ...(entry?.state === 'ok' ? entry.profile : createProfile(name)), lastPlayed: now.toISOString() };

  /**
   * Returns why it did not work. Reads the record again first: browsers without locks let two windows play the same
   * player, and neither may lower the result of the other or overwrite the record of a newer version.
   */
  const write = async (): Promise<string | null> => {
    try {
      const stored = await store.get(key);
      if (stored?.state === 'newer') return newerMeanwhile(profile.name);
      if (stored?.state === 'damaged') {
        await store.setAside(key);
        notes.push('The saved results were damaged and set aside. You start with empty results.');
      }
      if (stored?.state === 'ok') {
        const { best, lastPlayed } = stored.profile;
        profile.best = improveBest(profile.best, { hits: best.hits, bestStreak: best.streak });
        if (lastPlayed !== null && Date.parse(lastPlayed) > Date.parse(profile.lastPlayed)) profile.lastPlayed = lastPlayed;
      }
      await store.save(key, profile);
      return null;
    } catch {
      return noRoom(profile.name);
    }
  };

  let failure = await write();
  if (failure) notes.push(failure);
  /** One after another, so that an older result never comes last. */
  let writing = Promise.resolve();
  return {
    key,
    name: profile.name,
    notes: [...notes],
    saveBest(score, failed) {
      const best = improveBest(profile.best, score);
      if (best === profile.best) return;
      profile.best = best;
      writing = writing.then(async () => {
        const before = failure;
        failure = await write();
        if (failure && !before) failed(failure);
      });
    },
  };
}

/** Deletes a player, unless another window or a newer version is using them. Rejects with words for the player. */
export async function deleteProfile(players: Players, choice: ProfileChoice): Promise<void> {
  const taken = await take(players, choice);
  if ('problem' in taken) throw new Error(taken.problem);
  try {
    await players.store.remove(choice.key);
  } catch {
    throw new Error(notDeleted(choice.name));
  } finally {
    taken.release();
  }
}

const NEXT = 'birdSimulator/next';

/** Remembers who plays after the page has been reloaded. Without storage the player screen simply appears again. */
export function rememberNext(target: Window, name: string): void {
  try {
    target.sessionStorage.setItem(NEXT, name);
  } catch {
    // Blocked.
  }
}

/** Who was remembered. Only once, so that a later reload asks again. */
export function takeNext(target: Window): ProfileChoice | null {
  try {
    const check = checkName(target.sessionStorage.getItem(NEXT) ?? '');
    target.sessionStorage.removeItem(NEXT);
    return check.ok ? { key: check.key, name: check.name } : null;
  } catch {
    return null;
  }
}
