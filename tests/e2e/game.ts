import { _electron as electron, expect, type Page } from '@playwright/test';

/** Starts the desktop game, runs the test in its window and fails on any error in the page. */
export async function playGame(play: (page: Page) => Promise<void>): Promise<void> {
  // Software rendering: CI machines have no GPU.
  const args = ['.', '--enable-unsafe-swiftshader'];
  if (process.platform === 'linux') args.push('--no-sandbox');
  const app = await electron.launch({ args });
  try {
    const page = await app.firstWindow();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.waitForFunction(() => window.birdSimulator !== undefined);
    await play(page);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
}

/** For tests that fake a device: whoever uses the computer meanwhile cannot steer the bird. */
export function ignoreRealInput(page: Page): Promise<void> {
  return page.evaluate(() => {
    for (const type of ['keydown', 'keyup', 'mousemove', 'click', 'blur']) {
      window.addEventListener(type, (event) => event.isTrusted && event.stopImmediatePropagation(), { capture: true });
    }
  });
}

export const birdState = (page: Page) => page.evaluate(() => window.birdSimulator.getState());
