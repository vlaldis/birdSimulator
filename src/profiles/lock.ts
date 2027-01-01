import type { ProfileKey } from './profile';

/** A page that is being reloaded gives its player back only after a moment, so ask again: how often, and after how many ms. */
const ATTEMPTS = 5;
const PAUSE = 100;

/**
 * Keeps a player to this window. Null when another window has it. Call the result to release it; closing the page
 * releases it as well. Browsers without locks do not tell, so there every player is free.
 */
export async function lockProfile(key: ProfileKey, { locks }: Pick<Navigator, 'locks'> = navigator): Promise<(() => void) | null> {
  // Missing on pages that are not loaded over HTTPS or from this computer.
  if (!locks) return () => {};
  // Waits for each answer however long it takes. A time limit would take a free player for a taken one while the page
  // is busy drawing the city.
  const ask = () =>
    new Promise<(() => void) | null>((answer, fail) => {
      const hold = (lock: Lock | null) => (lock ? new Promise<void>((release) => answer(release)) : answer(null));
      locks.request(`birdSimulator/profile/${key}`, { ifAvailable: true }, hold).catch(fail);
    });
  try {
    for (let attempt = 1; ; attempt++) {
      const release = await ask();
      if (release || attempt === ATTEMPTS) return release;
      await new Promise((resolve) => setTimeout(resolve, PAUSE));
    }
  } catch (error) {
    // Blocked together with the storage. That must not stop the game.
    console.warn('Players cannot be kept to one window:', error);
    return () => {};
  }
}
