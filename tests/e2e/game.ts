import { _electron as electron, expect, type Page } from '@playwright/test';

/** Starts the desktop game, runs the test in its window and fails on any error in the page. */
export async function playGame(play: (page: Page) => Promise<void>): Promise<void> {
  // Software rendering: CI machines have no GPU. Without choosing it for ANGLE, the GPU process there crashes at the
  // start and takes the WebGL context of the game with it.
  const args = ['.', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  if (process.platform === 'linux') args.push('--no-sandbox');
  const app = await electron.launch({ args });
  try {
    const page = await app.firstWindow();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.waitForFunction(() => window.birdSimulator !== undefined, undefined, { timeout: 20_000 });
    await requireWebGL(page);
    await play(page);
    await requireWebGL(page);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
}

/** Without a WebGL context the simulation runs on but nothing is drawn. A loss is reported even if it is restored. */
function requireWebGL(page: Page): Promise<void> {
  return page.evaluate(() => {
    const onLost = () => {
      throw new Error('The WebGL context was lost');
    };
    window.addEventListener('webglcontextlost', onLost, { capture: true, once: true });
    if (document.querySelector('canvas')?.getContext('webgl2')?.isContextLost() !== false) onLost();
  });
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

/** The line with the controls at the bottom of the screen. */
export const hint = (page: Page) => page.locator('body > div');

/** Above every building, where steering cannot end in a hit. */
export async function climbAboveRoofs(page: Page): Promise<void> {
  const send = (type: string) =>
    page.evaluate((type) => window.dispatchEvent(new KeyboardEvent(type, { code: 'KeyW' })), type);
  await send('keydown');
  await expect.poll(async () => (await birdState(page)).y, { timeout: 15_000 }).toBeGreaterThan(35);
  await send('keyup');
  await expect.poll(async () => (await birdState(page)).pitch).toBeLessThan(0.01);
}
