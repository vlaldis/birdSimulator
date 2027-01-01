import { expect, test, type Page } from '@playwright/test';
import { birdState, climbAboveRoofs, hint, ignoreRealInput, playGame } from './game';

const turnRate = async (page: Page) => (await birdState(page)).turnRate;
const pitch = async (page: Page) => (await birdState(page)).pitch;

/** Real pointer lock needs a focused window, which a CI machine cannot promise. */
const fakePointerLock = (page: Page) =>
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

/** Where the camera is around the bird: 1 straight ahead of it, -1 straight behind. */
const waitForView = (page: Page, side: 'front' | 'behind') =>
  page.waitForFunction((side) => {
    const { getCamera, getState } = window.birdSimulator;
    const { x, z, yaw } = getState();
    const camera = getCamera()!;
    const ahead = (camera.x - x) * Math.sin(yaw) - (camera.z - z) * Math.cos(yaw);
    const share = ahead / Math.hypot(camera.x - x, camera.z - z);
    return side === 'front' ? share > 0.9 : share < -0.98;
  }, side);

/** The bird has to fly straight on while the player looks around. */
async function expectStraightFlight(page: Page, yaw: number): Promise<void> {
  const bird = await birdState(page);
  expect(bird).toMatchObject({ mode: 'flying', turnRate: 0 });
  expect(bird.yaw).toBe(yaw);
}

test('a gamepad steers when plugged in during play and stops when unplugged', () =>
  playGame(async (page) => {
    await ignoreRealInput(page);
    await climbAboveRoofs(page);
    const plugIn = (axes: number[] | null) =>
      page.evaluate((axes) => {
        const pads = [axes && ({ connected: true, axes, buttons: [] } as unknown as Gamepad)];
        navigator.getGamepads = () => pads;
      }, axes);

    await plugIn([0.7, -0.7]);
    await expect.poll(() => turnRate(page)).toBeGreaterThan(0.5);
    await expect.poll(() => pitch(page)).toBeGreaterThan(0.2);

    await plugIn(null);
    await expect.poll(() => turnRate(page)).toBeLessThan(0.01);
    await expect.poll(() => pitch(page)).toBeLessThan(0.01);
  }));

test('a click captures the mouse for steering; Escape and losing focus release it', () =>
  playGame(async (page) => {
    await ignoreRealInput(page);
    const flightHint = hint(page);
    await expect(flightHint).toHaveCSS('opacity', '1');
    await expect(flightHint).toContainText('Click to steer');
    await climbAboveRoofs(page);
    await fakePointerLock(page);
    const click = () => page.evaluate(() => document.body.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    const moveMouse = () =>
      page.evaluate(() => window.dispatchEvent(new MouseEvent('mousemove', { movementX: 300, movementY: -300 })));
    const isCaptured = () => page.evaluate(() => document.pointerLockElement === document.body);
    /** The highest turn rate over the next half second of the game's own time. */
    const strongestTurn = () =>
      page.evaluate(
        () =>
          new Promise<number>((resolve) => {
            const from = performance.now();
            let strongest = 0;
            const watch = () => {
              strongest = Math.max(strongest, Math.abs(window.birdSimulator.getState().turnRate));
              if (performance.now() - from < 500) requestAnimationFrame(watch);
              else resolve(strongest);
            };
            watch();
          }),
      );

    // Climbing with the keyboard has already hidden the hint.
    await expect(flightHint).toHaveCSS('opacity', '0');
    await moveMouse();
    expect(await strongestTurn()).toBe(0);

    const releases = {
      Escape: () => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' })),
      blur: () => window.dispatchEvent(new Event('blur')),
    };
    for (const release of Object.values(releases)) {
      await click();
      expect(await isCaptured()).toBe(true);
      await expect(flightHint).toHaveCSS('opacity', '0');
      await moveMouse();
      expect(await strongestTurn()).toBeGreaterThan(0.3);
      expect(await pitch(page)).toBeGreaterThan(0);

      await page.evaluate(release);
      expect(await isCaptured()).toBe(false);
      await expect(flightHint).toHaveCSS('opacity', '1');
      await expect.poll(() => turnRate(page)).toBeLessThan(0.001);
      await moveMouse();
      expect(await strongestTurn()).toBeLessThan(0.001);
    }
  }));

test('the right stick shows the bird from the front without steering, then the view returns', () =>
  playGame(async (page) => {
    await ignoreRealInput(page);
    await climbAboveRoofs(page);
    const { yaw } = await birdState(page);
    const pushRightStick = (x: number) =>
      page.evaluate((x) => {
        const pad = { connected: true, axes: [0, 0, x, 0], buttons: [], mapping: 'standard' } as unknown as Gamepad;
        navigator.getGamepads = () => [pad];
      }, x);

    await waitForView(page, 'behind');
    await pushRightStick(1);
    await waitForView(page, 'front');
    await pushRightStick(0);
    await page.screenshot({ path: test.info().outputPath('front.png') });
    await expectStraightFlight(page, yaw);
    await waitForView(page, 'behind');
    await expectStraightFlight(page, yaw);
  }));

test('dragging with the right button looks around with a captured mouse, and Escape ends it', () =>
  playGame(async (page) => {
    await ignoreRealInput(page);
    await climbAboveRoofs(page);
    const { yaw } = await birdState(page);
    await fakePointerLock(page);
    const send = (type: string, init: Pick<MouseEventInit, 'button' | 'buttons' | 'movementX'> = {}) =>
      page.evaluate(
        ([type, init]) => document.body.dispatchEvent(new MouseEvent(type, { bubbles: true, ...init })),
        [type, init] as const,
      );

    await send('click');
    await send('mousedown', { button: 2, buttons: 2 });
    await send('mousemove', { movementX: 520, buttons: 2 });
    await waitForView(page, 'front');
    await expectStraightFlight(page, yaw);

    // The button is still held, but the drag is over: the view returns in spite of further movement.
    await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' })));
    await send('mousemove', { movementX: 200, buttons: 2 });
    await waitForView(page, 'behind');
    await expectStraightFlight(page, yaw);
  }));

for (const captured of [false, true]) {
  test(`a real right-button drag shows the bird from the front, pointer captured: ${captured}`, () => {
    test.skip(captured && !!process.env.CI, 'Real pointer lock needs a focused window');
    return playGame(async (page) => {
      await ignoreRealInput(page, { exceptMouse: true });
      await climbAboveRoofs(page);
      const { yaw } = await birdState(page);
      const menus = await page.evaluateHandle(() => {
        const seen: boolean[] = [];
        window.addEventListener('contextmenu', (event) => seen.push(event.defaultPrevented));
        return seen;
      });
      const isCaptured = () => page.evaluate(() => document.pointerLockElement === document.body);

      await page.mouse.move(60, 180);
      if (captured) {
        await page.mouse.click(60, 180);
        await expect.poll(isCaptured).toBe(true);
      }
      await page.mouse.down({ button: 'right' });
      await page.mouse.move(580, 180, { steps: 10 });
      await waitForView(page, 'front');
      await expectStraightFlight(page, yaw);
      await page.screenshot({ path: test.info().outputPath('front.png') });

      // Longer than the delay of the return: a held button keeps the view.
      await page.waitForTimeout(2500);
      await waitForView(page, 'front');
      expect(await isCaptured()).toBe(captured);
      await page.mouse.up({ button: 'right' });
      await waitForView(page, 'behind');
      await expectStraightFlight(page, yaw);
      const prevented = await menus.jsonValue();
      // Chromium asks for the menu only while the pointer is free.
      if (!captured) expect(prevented).toHaveLength(1);
      expect(prevented).not.toContain(false);
    });
  });
}
