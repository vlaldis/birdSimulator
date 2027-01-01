import { lockProfile } from './lock';
import { checkName, createProfile, improveBest, type ProfileKey } from './profile';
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

type Lock = typeof lockProfile;

export const alreadyPlaying = (name: string) => `${name} is already playing in another window.`;
const noRoom = (name: string) => `There is no room to store the results of ${name}. They will be gone when you close the game.`;

/** Opens the chosen player, or says why that is not possible. */
export async function openSession(
  store: ProfileStore,
  { key, name }: ProfileChoice,
  now: Date,
  lock: Lock = lockProfile,
): Promise<Session | { problem: string }> {
  const release = await lock(key);
  if (!release) return { problem: alreadyPlaying(name) };
  // Only now, because another window may have changed the record until it gave the player up.
  const entry = (await store.list()).find((entry) => entry.key === key);
  if (entry?.state === 'newer') {
    release();
    return { problem: 'Reload the page to get the newer version.' };
  }
  const notes: string[] = [];
  let profile = { ...(entry?.state === 'ok' ? entry.profile : createProfile(name)), lastPlayed: now.toISOString() };
  let canSave = true;
  try {
    if (entry?.state === 'damaged') {
      await store.setAside(key);
      notes.push(`The saved results of ${name} were damaged. They were set aside, and ${name} starts with empty results.`);
    }
    await store.save(key, profile);
  } catch {
    canSave = false;
    notes.push(noRoom(name));
  }
  return {
    key,
    name: profile.name,
    notes,
    saveBest(score, failed) {
      const best = improveBest(profile.best, score);
      if (best === profile.best) return;
      profile = { ...profile, best };
      store.save(key, profile).then(
        () => (canSave = true),
        () => {
          if (canSave) failed(noRoom(profile.name));
          canSave = false;
        },
      );
    },
  };
}

/** Deletes a player, unless another window is using them. */
export async function deleteProfile(store: ProfileStore, key: ProfileKey, name: string, lock: Lock = lockProfile): Promise<void> {
  const release = await lock(key);
  if (!release) throw new Error(alreadyPlaying(name));
  try {
    await store.remove(key);
  } finally {
    release();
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
