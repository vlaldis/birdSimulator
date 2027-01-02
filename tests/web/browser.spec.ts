import { expect, test, type Page } from '@playwright/test';
import { birdState, playAs } from '../e2e/game';

const NARROW = { width: 360, height: 640 };
const WIDE = { width: 1280, height: 720 };

const note = (page: Page) => page.getByTestId('note');
const message = (page: Page) => page.getByTestId('message');

/** Opens the game and plays as a new player. */
async function openGame(page: Page): Promise<void> {
  await page.goto('');
  await page.waitForFunction(() => window.birdSimulator?.getCamera());
  // Skips the fade of the title.
  await page.addStyleTag({ content: '#title.leaving { display: none; }' });
  await playAs(page, 'Tester');
}

async function takePictures(page: Page, name: string): Promise<void> {
  for (const [size, viewport] of Object.entries({ wide: WIDE, narrow: NARROW })) {
    await page.setViewportSize(viewport);
    // The game may draw slowly, and a new size needs a picture.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    await page.screenshot({ path: test.info().outputPath(`${name}-${size}.png`) });
  }
}

test('runs under a sub-path and makes no requests after loading', async ({ page }) => {
  const requests: string[] = [];
  const problems: string[] = [];
  page.on('request', (request) => request.url().startsWith('data:') || requests.push(request.url()));
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (entry) => entry.type() === 'error' && problems.push(entry.text()));
  await openGame(page);
  expect(requests.map((url) => new URL(url).pathname)).toEqual([
    '/birdSimulator/',
    expect.stringMatching(/^\/birdSimulator\/assets\/index-.*\.js$/),
  ]);

  const before = await birdState(page);
  await page.keyboard.down('KeyW');
  await expect.poll(async () => (await birdState(page)).y).toBeGreaterThan(before.y + 1);
  await page.keyboard.up('KeyW');
  await page.keyboard.press('KeyE');
  expect(requests).toHaveLength(2);
  expect(problems).toEqual([]);

  const refused = await page.evaluate(() => fetch('./index.html').then(() => false, () => true));
  expect(refused).toBe(true);
});

test('a key pressed with Ctrl does not steer, and game keys do not scroll', async ({ page }) => {
  await openGame(page);
  const prevented = (init: { code: string; ctrlKey?: boolean }) =>
    page.evaluate((init) => !document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })), init);
  expect(await prevented({ code: 'Space' })).toBe(true);
  expect(await prevented({ code: 'KeyD', ctrlKey: true })).toBe(false);
  const time = await page.evaluate(() => performance.now());
  await page.waitForFunction((time) => performance.now() > time + 500, time);
  expect((await birdState(page)).yaw).toBe(0);
});

test('a click captures the mouse, Esc releases it and a click captures it again', async ({ page }) => {
  await openGame(page);
  const captured = () => page.evaluate(() => document.pointerLockElement === document.body);
  // Chromium refuses a capture for about a second after Esc, so the player may have to click again.
  const capture = () =>
    expect(async () => {
      await page.mouse.click(400, 250);
      expect(await captured()).toBe(true);
    }).toPass({ timeout: 10_000 });
  await capture();
  await page.keyboard.press('Escape');
  await expect.poll(captured).toBe(false);
  await capture();
});

test('software drawing is explained in a note that can be closed', async ({ page }) => {
  await openGame(page);
  await expect(note(page)).toContainText('will run slowly');
  await takePictures(page, 'software');
  await note(page).getByRole('button', { name: 'Close' }).click();
  await expect(note(page)).toHaveCount(0);
  expect(await page.evaluate(() => document.pointerLockElement)).toBeNull();
});

test('without WebGL 2 the page says what to do', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.goto('');
  await expect(message(page)).toHaveText(
    'This browser cannot draw 3D graphics. Turn on hardware acceleration in its settings, or try another browser.',
  );
  await takePictures(page, 'no-webgl');
});

test('a lost graphics context stops the game and offers to reload', async ({ page }) => {
  await openGame(page);
  const setContext = (lost: boolean) =>
    page.evaluate((lost) => {
      const gl = document.querySelector('canvas')!.getContext('webgl2')!;
      const holder = window as unknown as { extension?: WEBGL_lose_context };
      holder.extension ??= gl.getExtension('WEBGL_lose_context')!;
      if (lost) holder.extension.loseContext();
      else holder.extension.restoreContext();
    }, lost);
  await setContext(true);
  await expect(message(page)).toBeVisible();
  const still = await birdState(page);
  await takePictures(page, 'lost');
  expect(await birdState(page)).toEqual(still);

  await setContext(false);
  await expect(message(page)).toHaveCount(0);
  await expect.poll(async () => (await birdState(page)).z).not.toBe(still.z);
  await takePictures(page, 'restored');

  await setContext(true);
  await page.evaluate(() => Object.assign(window, { old: true }));
  await message(page).getByRole('button', { name: 'Reload' }).click();
  await page.waitForFunction(() => !('old' in window) && window.birdSimulator?.getCamera());
});

test('time does not pass while the tab is hidden', async ({ page }) => {
  await openGame(page);
  // Headless browsers never hide a tab, so this does what a real one does: it draws nothing and reports the change.
  const moved = await page.evaluate(async () => {
    const nextFrame = window.requestAnimationFrame.bind(window);
    let held: FrameRequestCallback | null = null;
    await new Promise<void>((hidden) => {
      window.requestAnimationFrame = (callback) => {
        held = callback;
        hidden();
        return 0;
      };
    });
    const before = window.birdSimulator.getState();
    await new Promise((done) => setTimeout(done, 400));
    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise((done) => nextFrame(done));
    held!(performance.now());
    const after = window.birdSimulator.getState();
    window.requestAnimationFrame = nextFrame;
    return Math.hypot(after.x - before.x, after.y - before.y, after.z - before.z);
  });
  expect(moved).toBe(0);
});

test.describe('on a phone', () => {
  test.use({ isMobile: true, hasTouch: true, viewport: NARROW });

  test('a note asks for a keyboard or a gamepad, and the player can go on', async ({ page }) => {
    await openGame(page);
    const needs = note(page).filter({ hasText: 'Bird Simulator needs a keyboard or a gamepad' });
    await expect(needs).toBeVisible();
    await takePictures(page, 'phone');
    // One note at a time: the other one waits.
    const slow = note(page).filter({ hasText: 'will run slowly' });
    await expect(slow).toBeHidden();
    await needs.getByRole('button', { name: 'Continue anyway' }).tap();
    await expect(needs).toHaveCount(0);
    await expect(slow).toBeVisible();
  });

  test('the note goes away when a gamepad turns up', async ({ page }) => {
    await openGame(page);
    const needs = note(page).filter({ hasText: 'needs a keyboard' });
    await expect(needs).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event('gamepadconnected')));
    await expect(needs).toHaveCount(0);
  });
});
