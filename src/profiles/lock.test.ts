import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lockProfile } from './lock';

/** Just enough of the Web Locks API: one holder per name. Each answer takes `delay` milliseconds. */
function createLocks(delay = 0) {
  const held = new Set<string>();
  const request = async (name: string, _: object, hold: (lock: object | null) => unknown) => {
    await new Promise((resolve) => setTimeout(resolve, delay));
    if (held.has(name)) return hold(null);
    held.add(name);
    await hold({ name });
    held.delete(name);
  };
  return { locks: { request } } as unknown as Navigator;
}

/** Lets the time pass that an answer needs. */
async function settle<T>(answer: Promise<T>): Promise<T> {
  await vi.advanceTimersByTimeAsync(10_000);
  return answer;
}

describe('lockProfile', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('gives a player to one window only, until it is released', async () => {
    const browser = createLocks();
    const release = await settle(lockProfile('anna', browser));
    expect(release).not.toBeNull();
    expect(await settle(lockProfile('eva', browser))).not.toBeNull();
    expect(await settle(lockProfile('anna', browser))).toBeNull();
    release!();
    expect(await settle(lockProfile('anna', browser))).not.toBeNull();
  });

  it('asks again while another page is just closing', async () => {
    const browser = createLocks();
    const release = await settle(lockProfile('anna', browser));
    const second = lockProfile('anna', browser);
    await vi.advanceTimersByTimeAsync(250);
    release!();
    expect(await settle(second)).not.toBeNull();
  });

  it('does not take a free player for a taken one when the answer comes late', async () => {
    expect(await settle(lockProfile('anna', createLocks(3000)))).not.toBeNull();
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
