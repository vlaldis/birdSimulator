import { describe, expect, it } from 'vitest';
import { createProfile } from './profile';
import { openProfileStore } from './store';

/** Like the storage of a browser. Refuses to grow beyond `room` characters. */
function createStorage(room = Infinity, texts: Record<string, string> = {}) {
  const size = () => Object.entries(texts).reduce((sum, [key, text]) => sum + key.length + text.length, 0);
  return {
    texts,
    get length() {
      return Object.keys(texts).length;
    },
    key: (index: number) => Object.keys(texts)[index] ?? null,
    getItem: (key: string) => texts[key] ?? null,
    setItem(key: string, text: string) {
      const before = texts[key];
      texts[key] = text;
      if (size() <= room) return;
      if (before === undefined) delete texts[key];
      else texts[key] = before;
      throw new Error('QuotaExceededError');
    },
    removeItem: (key: string) => void delete texts[key],
    setRoom: (now: number) => (room = now),
    size,
  };
}

const open = (localStorage: object) => openProfileStore({ localStorage } as unknown as Window);
const ANNA = { ...createProfile('Anna'), lastPlayed: '2027-01-01T10:00:00.000Z', best: { hits: 3, streak: 2, pecks: 1 } };
const EVA = { ...createProfile('Eva'), lastPlayed: '2027-01-02T10:00:00.000Z' };
const keysOf = async (store: ReturnType<typeof open>) => (await store.list()).map(({ key }) => key);

describe('openProfileStore', () => {
  it('finds the players again, the one played last first', async () => {
    const storage = createStorage();
    const store = open(storage);
    await store.save('zoe', createProfile('Zoe'));
    await store.save('anna', ANNA);
    await store.save('eva', EVA);
    await store.save('ben', createProfile('Ben'));
    const again = open(storage);
    expect(again.durable).toBe(true);
    expect(await keysOf(again)).toEqual(['eva', 'anna', 'ben', 'zoe']);
    expect((await again.list())[1]).toEqual({ key: 'anna', state: 'ok', profile: ANNA });
  });

  it('writes before it returns', () => {
    const storage = createStorage();
    void open(storage).save('anna', ANNA);
    expect(storage.texts['birdSimulator/profile/anna']).toContain('"hits":3');
  });

  it('leaves the data of other pages alone and leaves nothing of its own behind', async () => {
    const storage = createStorage(Infinity, { theme: 'dark', 'birdSimulator/other': '1' });
    expect(await open(storage).list()).toEqual([]);
    expect(storage.texts).toEqual({ theme: 'dark', 'birdSimulator/other': '1' });
  });

  it('sets a damaged record aside and keeps its text', async () => {
    const storage = createStorage(Infinity, { 'birdSimulator/profile/anna': '{oops' });
    const store = open(storage);
    expect(await store.list()).toEqual([{ key: 'anna', state: 'damaged' }]);
    await store.setAside('anna');
    await store.setAside('nobody');
    expect(storage.texts).toEqual({ 'birdSimulator/damaged/anna': '{oops' });
    expect(await store.list()).toEqual([]);
  });

  it('keeps every damaged record of a player, and deletes them all with the player', async () => {
    const storage = createStorage();
    const store = open(storage);
    for (const text of ['{one', '{two', '{three']) {
      storage.setItem('birdSimulator/profile/anna', text);
      await store.setAside('anna');
    }
    expect(storage.texts).toEqual({
      'birdSimulator/damaged/anna': '{one',
      'birdSimulator/damaged-2/anna': '{two',
      'birdSimulator/damaged-3/anna': '{three',
    });
    await store.remove('anna');
    expect(storage.texts).toEqual({});
  });

  it('reads one player', async () => {
    const store = open(createStorage());
    await store.save('anna', ANNA);
    expect(await store.get('anna')).toEqual({ key: 'anna', state: 'ok', profile: ANNA });
    expect(await store.get('eva')).toBeNull();
  });

  it('deletes everything about one player only', async () => {
    const storage = createStorage(Infinity, { 'birdSimulator/damaged/anna': '{oops' });
    const store = open(storage);
    await store.save('anna', ANNA);
    await store.save('eva', EVA);
    await store.remove('anna');
    expect(Object.keys(storage.texts)).toEqual(['birdSimulator/profile/eva']);
  });

  it('still reads and deletes when full, but reports that it cannot save', async () => {
    const storage = createStorage();
    await open(storage).save('anna', ANNA);
    storage.setRoom(storage.size());
    const store = open(storage);
    expect(store.durable).toBe(true);
    await expect(store.save('eva', EVA)).rejects.toThrow('Quota');
    expect(await keysOf(store)).toEqual(['anna']);
    await store.remove('anna');
    expect(await keysOf(store)).toEqual([]);
  });

  it.each([
    ['throws', { get localStorage() { throw new Error('SecurityError'); } }],
    ['is missing', { localStorage: null }],
    ['has no room at all', { localStorage: createStorage(0) }],
  ])('keeps the players in memory when the storage %s', async (_, target) => {
    const store = openProfileStore(target as unknown as Window);
    expect(store.durable).toBe(false);
    await store.save('anna', ANNA);
    await store.save('eva', EVA);
    await store.remove('eva');
    expect(await store.list()).toEqual([{ key: 'anna', state: 'ok', profile: ANNA }]);
  });
});
