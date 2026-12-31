import { expect, test, type Page } from '@playwright/test';
import { birdState, climbAboveRoofs, hint, ignoreRealInput, playGame } from './game';

const turnRate = async (page: Page) => (await birdState(page)).turnRate;
const pitch = async (page: Page) => (await birdState(page)).pitch;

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
    // Real pointer lock needs a focused window, which a CI machine cannot promise.
    await page.evaluate(() => {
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
