import { parseProfile, type Profile, type ProfileEntry, type ProfileKey } from './profile';

/** Where players are kept. Asynchronous, so that a database can take its place later. */
export interface ProfileStore {
  /** False when the players are gone once the page is closed. */
  readonly durable: boolean;
  /** The one played last comes first. */
  list(): Promise<ProfileEntry[]>;
  /** Null when nothing is stored under this key. */
  get(key: ProfileKey): Promise<ProfileEntry | null>;
  /** Writes before it returns. Rejects when nothing more can be stored. */
  save(key: ProfileKey, profile: Profile): Promise<void>;
  /** Takes a damaged record out of the list but keeps its text, beside those set aside before. */
  setAside(key: ProfileKey): Promise<void>;
  /** Deletes everything about the player, also what was set aside. */
  remove(key: ProfileKey): Promise<void>;
}

/** Other pages of the same host share the storage, so every key starts with the name of the game. */
const PROFILE = 'birdSimulator/profile/';
/** Of the same player, the second one has a number, and so on. */
const damagedKey = (key: ProfileKey, count: number) =>
  `birdSimulator/damaged${count === 1 ? '' : `-${count}`}/${key}`;
const PROBE = 'birdSimulator/probe';

type Texts = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

function createMemory(): Texts {
  const texts = new Map<string, string>();
  return {
    get length() {
      return texts.size;
    },
    key: (index) => [...texts.keys()][index] ?? null,
    getItem: (key) => texts.get(key) ?? null,
    setItem: (key, text) => void texts.set(key, text),
    removeItem: (key) => void texts.delete(key),
  };
}

/** The storage of the browser, or null when it is blocked. */
function findStorage(target: Window): Texts | null {
  try {
    const storage = target.localStorage;
    try {
      storage.setItem(PROBE, '');
      storage.removeItem(PROBE);
    } catch (error) {
      // Full, but its players can still be read and deleted. Some browsers block it by giving it no room at all.
      if (storage.length === 0) throw error;
    }
    return storage;
  } catch {
    return null;
  }
}

/** Newest first. Those without a readable date go last, by name. */
function compareEntries(a: ProfileEntry, b: ProfileEntry): number {
  const time = (entry: ProfileEntry) =>
    entry.state === 'ok' && entry.profile.lastPlayed !== null ? Date.parse(entry.profile.lastPlayed) : 0;
  return time(b) - time(a) || a.key.localeCompare(b.key);
}

export function openProfileStore(target: Window): ProfileStore {
  const storage = findStorage(target);
  const texts = storage ?? createMemory();
  /** How many damaged records of this player were set aside. */
  const countDamaged = (key: ProfileKey) => {
    let count = 0;
    while (texts.getItem(damagedKey(key, count + 1)) !== null) count++;
    return count;
  };
  // Each function does its work before the first `await`, so at once.
  return {
    durable: storage !== null,
    async list() {
      const entries: ProfileEntry[] = [];
      for (let index = 0; index < texts.length; index++) {
        const name = texts.key(index);
        if (!name?.startsWith(PROFILE)) continue;
        const text = texts.getItem(name);
        // Another tab may have deleted it just now.
        if (text !== null) entries.push(parseProfile(name.slice(PROFILE.length), text));
      }
      return entries.sort(compareEntries);
    },
    async get(key) {
      const text = texts.getItem(PROFILE + key);
      return text === null ? null : parseProfile(key, text);
    },
    async save(key, profile) {
      texts.setItem(PROFILE + key, JSON.stringify(profile));
    },
    async setAside(key) {
      const text = texts.getItem(PROFILE + key);
      if (text === null) return;
      // First, because a full storage has no room for two copies.
      texts.removeItem(PROFILE + key);
      try {
        texts.setItem(damagedKey(key, countDamaged(key) + 1), text);
      } catch (error) {
        texts.setItem(PROFILE + key, text);
        throw error;
      }
    },
    async remove(key) {
      texts.removeItem(PROFILE + key);
      for (let count = countDamaged(key); count > 0; count--) texts.removeItem(damagedKey(key, count));
    },
  };
}
