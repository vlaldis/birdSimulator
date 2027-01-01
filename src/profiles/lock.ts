import type { ProfileKey } from './profile';

/** A page that is being reloaded gives its player back only after a moment, in milliseconds. */
const PATIENCE = 400;

/**
 * Keeps a player to this window. Null when another window has it. Call the result to release it; closing the page
 * releases it as well. Browsers without locks do not tell, so there every player is free.
 */
export async function lockProfile(key: ProfileKey, { locks }: Pick<Navigator, 'locks'> = navigator): Promise<(() => void) | null> {
  // Missing on pages that are not loaded over HTTPS or from this computer.
  if (!locks) return () => {};
  const patience = new AbortController();
  const timer = setTimeout(() => patience.abort(), PATIENCE);
  try {
    return await new Promise((locked, refused) => {
      const hold = () => new Promise<void>((release) => locked(release));
      locks.request(`birdSimulator/profile/${key}`, { signal: patience.signal }, hold).catch(refused);
    });
  } catch (error) {
    if (patience.signal.aborted) return null;
    // Blocked together with the storage. That must not stop the game.
    console.warn('Players cannot be kept to one window:', error);
    return () => {};
  } finally {
    clearTimeout(timer);
  }
}
