import { _electron as electron, expect, type ElectronApplication, type Page } from '@playwright/test';

/**
 * Size of the window during tests. Software rendering needs about 0.5 s for a full-size picture of the city, and the
 * game slows down below 4 frames per second. Only the size differs: the tests draw everything that players see.
 */
const SMALL_WINDOW = [640, 360] as const;
/** The size in which the desktop game opens. */
export const FULL_WINDOW = [1280, 720] as const;

/** Resizes the window and waits until the game draws in the new size. */
export async function resizeWindow(app: ElectronApplication, page: Page, size: readonly [number, number]): Promise<void> {
  await app.evaluate(({ BrowserWindow }, [width, height]) => {
    BrowserWindow.getAllWindows()[0]!.setContentSize(width, height);
  }, size);
  await page.waitForFunction(([width]) => {
    const canvas = document.querySelector('canvas');
    return window.innerWidth === width && canvas?.width === width;
  }, size);
}

/** Starts the desktop game, runs the test in its window and fails on any error in the page. */
export async function playGame(play: (page: Page, app: ElectronApplication) => Promise<void>): Promise<void> {
  // Software rendering: CI machines have no GPU. Without choosing it for ANGLE, the GPU process there crashes at the
  // start and takes the WebGL context of the game with it.
  const args = ['.', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--force-device-scale-factor=1'];
  if (process.platform === 'linux') args.push('--no-sandbox');
  const app = await electron.launch({ args });
  try {
    const page = await app.firstWindow();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.waitForFunction(() => window.birdSimulator !== undefined, undefined, { timeout: 20_000 });
    await requireWebGL(page);
    // Skips the fade of the title: it would be in the screenshots, and waiting for it would let the bird fly on.
    await page.addStyleTag({ content: '#title.leaving { display: none; }' });
    await expect(page.locator('#title')).toBeHidden({ timeout: 15_000 });
    await resizeWindow(app, page, SMALL_WINDOW);
    await play(page, app);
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

const KEYBOARD_EVENTS = ['keydown', 'keyup', 'blur'];
const MOUSE_EVENTS = ['mousemove', 'mousedown', 'mouseup', 'click', 'contextmenu'];

/** For tests that fake a device: whoever uses the computer meanwhile cannot steer the bird or drop anything. */
export function ignoreRealInput(page: Page, { exceptMouse = false } = {}): Promise<void> {
  return page.evaluate(
    (types) => {
      for (const type of types) {
        window.addEventListener(type, (event) => event.isTrusted && event.stopImmediatePropagation(), { capture: true });
      }
      navigator.getGamepads = () => [];
    },
    exceptMouse ? KEYBOARD_EVENTS : [...KEYBOARD_EVENTS, ...MOUSE_EVENTS],
  );
}

/** Real pointer lock needs a focused window, which a CI machine cannot promise. */
export const fakePointerLock = (page: Page) =>
  page.evaluate(() => {
    let locked: Element | null = null;
    const lock = (element: Element | null) => {
      if (locked === element) return;
      locked = element;
      document.dispatchEvent(new Event('pointerlockchange'));
    };
    Object.defineProperty(document, 'pointerLockElement', { get: () => locked });
    document.exitPointerLock = () => lock(null);
    document.body.requestPointerLock = () => Promise.resolve(lock(document.body));
  });

export const birdState = (page: Page) => page.evaluate(() => window.birdSimulator.getState());

/** The line with the controls at the bottom of the screen. */
export const hint = (page: Page) => page.getByTestId('hint');

/** Above every building, where steering cannot end in a hit. */
export async function climbAboveRoofs(page: Page): Promise<void> {
  const send = (type: string) =>
    page.evaluate((type) => window.dispatchEvent(new KeyboardEvent(type, { code: 'KeyW' })), type);
  await send('keydown');
  await expect.poll(async () => (await birdState(page)).y, { timeout: 15_000 }).toBeGreaterThan(35);
  await send('keyup');
  await expect.poll(async () => (await birdState(page)).pitch).toBeLessThan(0.01);
}
