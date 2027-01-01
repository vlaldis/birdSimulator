import { describe, expect, it, vi } from 'vitest';
import { createProfile, type Profile } from './profile';
import { deleteProfile, openSession, rememberNext, takeNext, type Session } from './session';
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
    const session = await openSession(store, choice, NOW, async () => lock);
    if ('problem' in session) throw new Error(session.problem);
    return session;
  };
  return { map, store, open, fill: () => (full = true), anna: () => JSON.parse(map.get('birdSimulator/profile/anna')!) as Profile };
}
const stored = (profile: object) => ({ 'birdSimulator/profile/anna': JSON.stringify(profile) });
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
    session.saveBest({ hits: 1, bestStreak: 1 }, noNote);
    expect(anna().best).toEqual({ hits: 4, streak: 2 });
    session.saveBest({ hits: 3, bestStreak: 3 }, noNote);
    expect(anna().best).toEqual({ hits: 4, streak: 3 });
    session.saveBest({ hits: 5, bestStreak: 3 }, noNote);
    expect(anna().best).toEqual({ hits: 5, streak: 3 });
  });

  it('sets a damaged record aside and says so', async () => {
    const { map, open, anna } = setUp({ 'birdSimulator/profile/anna': '{oops' });
    expect((await open()).notes).toEqual([expect.stringContaining('damaged')]);
    expect(map.get('birdSimulator/damaged/anna')).toBe('{oops');
    expect(anna().best).toEqual({ hits: 0, streak: 0 });
  });

  it('leaves a newer record untouched and gives the player back', async () => {
    const { map, store } = setUp(stored({ version: 2 }));
    const release = free();
    expect(await openSession(store, ANNA, NOW, async () => release)).toEqual({ problem: expect.stringContaining('newer') });
    expect(release).toHaveBeenCalledTimes(1);
    expect([...map.values()]).toEqual(['{"version":2}']);
  });

  it('refuses a player of another window', async () => {
    const { map, store } = setUp();
    const problem = 'Anna is already playing in another window.';
    expect(await openSession(store, ANNA, NOW, async () => null)).toEqual({ problem });
    expect(map.size).toBe(0);
  });

  it('lets the game run when the storage is full, and says it once', async () => {
    const full = setUp(stored(createProfile('Anna')));
    full.fill();
    const fromStart: Session = await full.open();
    expect(fromStart.notes).toEqual([expect.stringContaining('no room')]);
    fromStart.saveBest({ hits: 1, bestStreak: 1 }, noNote);

    const later = setUp();
    const session = await later.open();
    later.fill();
    const failed = vi.fn();
    for (const hits of [1, 2]) {
      session.saveBest({ hits, bestStreak: hits }, failed);
      await new Promise((done) => setTimeout(done));
    }
    expect(failed).toHaveBeenCalledTimes(1);
  });
});

describe('deleteProfile', () => {
  it('deletes a player who is free and gives them back', async () => {
    const { map, store } = setUp(stored(createProfile('Anna')));
    const release = free();
    await deleteProfile(store, 'anna', 'Anna', async () => release);
    expect(map.size).toBe(0);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('keeps a player of another window', async () => {
    const { map, store } = setUp(stored(createProfile('Anna')));
    await expect(deleteProfile(store, 'anna', 'Anna', async () => null)).rejects.toThrow('Anna is already playing in another window.');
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
