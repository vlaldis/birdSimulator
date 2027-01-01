import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lockProfile } from './lock';

/** Just enough of the Web Locks API: one holder per name, the others wait in line. */
function createLocks() {
  const held = new Map<string, Promise<unknown>>();
  const request = async (name: string, { signal }: { signal: AbortSignal }, hold: () => Promise<void>) => {
    const aborted = new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
    while (held.has(name)) await Promise.race([held.get(name), aborted]);
    const done = hold();
    held.set(name, done);
    await done;
    held.delete(name);
  };
  return { locks: { request } } as unknown as Navigator;
}

describe('lockProfile', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('gives a player to one window only, until it is released', async () => {
    const browser = createLocks();
    const release = await lockProfile('anna', browser);
    expect(release).not.toBeNull();
    expect(await lockProfile('eva', browser)).not.toBeNull();
    const second = lockProfile('anna', browser);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await second).toBeNull();
    release!();
    await vi.advanceTimersByTimeAsync(0);
    expect(await lockProfile('anna', browser)).not.toBeNull();
  });

  it('waits a moment for a page that is just closing', async () => {
    const browser = createLocks();
    const release = await lockProfile('anna', browser);
    const second = lockProfile('anna', browser);
    await vi.advanceTimersByTimeAsync(200);
    release!();
    expect(await second).not.toBeNull();
  });

  it('keeps a lock longer than it would wait for one', async () => {
    const browser = createLocks();
    await lockProfile('anna', browser);
    await vi.advanceTimersByTimeAsync(5000);
    const second = lockProfile('anna', browser);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await second).toBeNull();
  });

  it('lets everybody play where there are no locks or they are blocked', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const blocked = { locks: { request: () => Promise.reject(new Error('SecurityError')) } } as unknown as Navigator;
    expect(await lockProfile('anna', {} as Navigator)).not.toBeNull();
    expect(await lockProfile('anna', blocked)).not.toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});
