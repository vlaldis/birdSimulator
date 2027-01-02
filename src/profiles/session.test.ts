import { describe, expect, it, vi } from 'vitest';
import { createProfile, type Profile } from './profile';
import { deleteProfile, findProblem, openSession, rememberNext, takeNext, type Session } from './session';
import { openProfileStore } from './store';

const NOW = new Date('2027-01-02T10:00:00.000Z');
const ANNA = { key: 'anna', name: 'Anna' };
const free = () => vi.fn();

/** A store in memory with the texts that the browser would hold. */
function setUp(texts: Record<string, string> = {}) {
  const map = new Map(Object.entries(texts));
  let full = false;
  const localStorage = {
    get length() {
      return map.size;
    },
    key: (index: number) => [...map.keys()][index] ?? null,
    getItem: (key: string) => map.get(key) ?? null,
    setItem(key: string, text: string) {
      if (full) throw new Error('full');
      map.set(key, text);
    },
    removeItem: (key: string) => void map.delete(key),
  };
  const store = openProfileStore({ localStorage } as unknown as Window);
  const open = async (choice = ANNA, lock = free()) => {
    const session = await openSession({ store, desktop: false, lock: async () => lock }, choice, NOW);
    if ('problem' in session) throw new Error(session.problem);
    return session;
  };
  return { map, store, open, fill: () => (full = true), anna: () => JSON.parse(map.get('birdSimulator/profile/anna')!) as Profile };
}
const stored = (profile: object) => ({ 'birdSimulator/profile/anna': JSON.stringify(profile) });
/** Lets a result that was handed over be stored. */
const settle = () => new Promise((done) => setTimeout(done));
const noNote = () => expect.unreachable();

describe('openSession', () => {
  it('creates a new player at once', async () => {
    const { open, anna } = setUp();
    expect(await open()).toMatchObject({ ...ANNA, notes: [] });
    expect(anna()).toEqual({ ...createProfile('Anna'), lastPlayed: NOW.toISOString() });
  });

  it('opens an existing player with the name and results it has', async () => {
    const { open, anna } = setUp(stored({ ...createProfile('ANNA'), best: { hits: 4, streak: 2 } }));
    expect((await open()).name).toBe('ANNA');
    expect(anna()).toMatchObject({ name: 'ANNA', lastPlayed: NOW.toISOString(), best: { hits: 4, streak: 2 } });
  });

  it('stores only better results', async () => {
    const { open, anna } = setUp(stored({ ...createProfile('Anna'), best: { hits: 4, streak: 2 } }));
    const session = await open();
    session.saveBest({ hits: 1, bestStreak: 1, pecks: 0 }, noNote);
    await settle();
    expect(anna().best).toEqual({ hits: 4, streak: 2, pecks: 0 });
    session.saveBest({ hits: 3, bestStreak: 3, pecks: 0 }, noNote);
    await settle();
    expect(anna().best).toEqual({ hits: 4, streak: 3, pecks: 0 });
    session.saveBest({ hits: 5, bestStreak: 3, pecks: 0 }, noNote);
    await settle();
    expect(anna().best).toEqual({ hits: 5, streak: 3, pecks: 0 });
  });

  it('stores more pecks without a hit, also into a record from before they were counted', async () => {
    const { open, anna } = setUp(stored({ ...createProfile('Anna'), best: { hits: 4, streak: 2 } }));
    const session = await open();
    expect(anna().best).toEqual({ hits: 4, streak: 2, pecks: 0 });
    session.saveBest({ hits: 0, bestStreak: 0, pecks: 3 }, noNote);
    await settle();
    expect(anna().best).toEqual({ hits: 4, streak: 2, pecks: 3 });
  });

  it('sets a damaged record aside and says so', async () => {
    const { map, open, anna } = setUp({ 'birdSimulator/profile/anna': '{oops' });
    expect((await open()).notes).toEqual([expect.stringContaining('damaged')]);
    expect(map.get('birdSimulator/damaged/anna')).toBe('{oops');
    expect(anna().best).toEqual({ hits: 0, streak: 0, pecks: 0 });
  });

  it('leaves a newer record untouched and gives the player back', async () => {
    const { map, store } = setUp(stored({ version: 2 }));
    const release = free();
    expect(await openSession({ store, desktop: false, lock: async () => release }, ANNA, NOW)).toEqual({ problem: expect.stringContaining('newer') });
    expect(release).toHaveBeenCalledTimes(1);
    expect([...map.values()]).toEqual(['{"version":2}']);
  });

  it('refuses a player of another window', async () => {
    const { map, store } = setUp();
    const problem = 'Anna is already playing in another window.';
    expect(await openSession({ store, desktop: false, lock: async () => null }, ANNA, NOW)).toEqual({ problem });
    expect(map.size).toBe(0);
  });

  it('lets the game run when the storage is full, and says it once', async () => {
    const full = setUp(stored(createProfile('Anna')));
    full.fill();
    const fromStart: Session = await full.open();
    expect(fromStart.notes).toEqual([expect.stringContaining('no room')]);
    const again = vi.fn();
    fromStart.saveBest({ hits: 1, bestStreak: 1, pecks: 0 }, again);
    await settle();
    expect(again).not.toHaveBeenCalled();

    const later = setUp();
    const session = await later.open();
    later.fill();
    const failed = vi.fn();
    for (const hits of [1, 2]) {
      session.saveBest({ hits, bestStreak: hits, pecks: 0 }, failed);
      await settle();
    }
    expect(failed).toHaveBeenCalledTimes(1);
  });
});

describe('openSession without locks', () => {
  it('never lowers a result or a date that another tab has stored', async () => {
    const { map, open, anna } = setUp();
    const session = await open();
    const other = { ...createProfile('Anna'), lastPlayed: '2027-01-03T10:00:00.000Z', best: { hits: 9, streak: 1, pecks: 4 } };
    map.set('birdSimulator/profile/anna', JSON.stringify(other));
    session.saveBest({ hits: 2, bestStreak: 2, pecks: 0 }, noNote);
    await settle();
    expect(anna()).toMatchObject({ lastPlayed: other.lastPlayed, best: { hits: 9, streak: 2, pecks: 4 } });
  });

  it('does not overwrite the record of a newer version', async () => {
    const { map, open } = setUp();
    const session = await open();
    map.set('birdSimulator/profile/anna', '{"version":2}');
    const failed = vi.fn();
    session.saveBest({ hits: 2, bestStreak: 2, pecks: 0 }, failed);
    await settle();
    expect(map.get('birdSimulator/profile/anna')).toBe('{"version":2}');
    expect(failed).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('newer version'));
  });

  it('stores the player again when the data was cleared during play', async () => {
    const { map, open, anna } = setUp();
    const session = await open();
    map.clear();
    session.saveBest({ hits: 2, bestStreak: 2, pecks: 0 }, noNote);
    await settle();
    expect(anna()).toMatchObject({ name: 'Anna', best: { hits: 2, streak: 2 } });
  });
});

describe('a player who cannot be opened', () => {
  it('has an impossible name: nothing is set aside, and it can be deleted', async () => {
    const { map, store } = setUp({ 'birdSimulator/profile/x<y': '{oops' });
    const release = free();
    const players = { store, desktop: false, lock: async () => release };
    const choice = { key: 'x<y', name: 'x<y' };
    expect(await openSession(players, choice, NOW)).toEqual({ problem: expect.stringContaining('only deleted') });
    expect(await findProblem(players, choice)).toContain('only deleted');
    expect(map.get('birdSimulator/profile/x<y')).toBe('{oops');
    await deleteProfile(players, choice);
    expect(map.size).toBe(0);
    expect(release).toHaveBeenCalledTimes(3);
  });

  it('comes from storage that cannot be read: the lock is given back', async () => {
    const { store } = setUp();
    const release = free();
    const broken = { ...store, get: () => Promise.reject(new Error('broken')) };
    const players = { store: broken, desktop: false, lock: async () => release };
    expect(await openSession(players, ANNA, NOW)).toEqual({ problem: expect.stringContaining('could not be read') });
    await expect(deleteProfile(players, ANNA)).rejects.toThrow('could not be read');
    expect(release).toHaveBeenCalledTimes(2);
  });

  it('is explained in the words of the desktop window there', async () => {
    const { store } = setUp(stored({ version: 2 }));
    const players = { store, desktop: true, lock: async () => free() };
    expect(await findProblem(players, ANNA)).toBe('Update the game to open this player.');
    expect(await findProblem({ ...players, desktop: false }, ANNA)).toBe('Reload the page to get the newer version.');
  });

  it('gives the lock back also when there is no problem', async () => {
    const { store } = setUp();
    const release = free();
    expect(await findProblem({ store, desktop: false, lock: async () => release }, ANNA)).toBeNull();
    expect(release).toHaveBeenCalledTimes(1);
  });
});

describe('deleteProfile', () => {
  it('leaves the record of a newer version', async () => {
    const { map, store } = setUp(stored({ version: 2 }));
    const release = free();
    await expect(deleteProfile({ store, desktop: false, lock: async () => release }, ANNA)).rejects.toThrow('newer');
    expect(map.size).toBe(1);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('deletes a player who is free and gives them back', async () => {
    const { map, store } = setUp(stored(createProfile('Anna')));
    const release = free();
    await deleteProfile({ store, desktop: false, lock: async () => release }, ANNA);
    expect(map.size).toBe(0);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('keeps a player of another window', async () => {
    const { map, store } = setUp(stored(createProfile('Anna')));
    await expect(deleteProfile({ store, desktop: false, lock: async () => null }, ANNA)).rejects.toThrow('Anna is already playing in another window.');
    expect(map.size).toBe(1);
  });
});

describe('the player after a reload', () => {
  it('is remembered once', () => {
    const map = new Map<string, string>();
    const sessionStorage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, text: string) => void map.set(key, text),
      removeItem: (key: string) => void map.delete(key),
    };
    const target = { sessionStorage } as unknown as Window;
    expect(takeNext(target)).toBeNull();
    rememberNext(target, 'Anna');
    expect(takeNext(target)).toEqual(ANNA);
    expect(takeNext(target)).toBeNull();
  });

  it('is not remembered where the storage is blocked', () => {
    const target = { get sessionStorage() { throw new Error('SecurityError'); } } as unknown as Window;
    rememberNext(target, 'Anna');
    expect(takeNext(target)).toBeNull();
  });
});
