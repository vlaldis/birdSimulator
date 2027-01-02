import { expect, test, type Page } from '@playwright/test';
import { birdState, climbAboveRoofs, fakePointerLock, ignoreRealInput, playGame } from './game';

/**
 * A faked gamepad flies low along the middle of the street and presses B once, when somebody is marked beyond the river.
 * Who is marked before it depends on how long the computer takes to start, and some of them stand at a corner where the
 * bird has to be steered away from a house after the peck.
 */
const attackFirstTarget = (page: Page) =>
  page.evaluate(() => {
    const HEIGHT = 4;
    const BEYOND_RIVER = -30;
    const clamp = (value: number, limit: number) => Math.min(limit, Math.max(-limit, value));
    // Through the dead zone and the curve of the stick.
    const push = (value: number) => Math.sign(value) * (0.15 + 0.85 * Math.sqrt(Math.abs(value)));
    let attacked = false;
    navigator.getGamepads = () => {
      const bird = window.birdSimulator.getState();
      const { phase, target } = window.birdSimulator.getAttack();
      const turn = clamp(3 * (clamp(-bird.x / 15, 0.4) - bird.yaw), 1);
      const climb = clamp((HEIGHT - bird.y) / 6, 0.45);
      // Held until the attack begins: the game also asks for the gamepads to turn the view, which ignores buttons.
      if (phase !== 'idle') attacked = true;
      const pressed = !attacked && target >= 0 && bird.z < BEYOND_RIVER;
      const buttons = [{ pressed: false }, { pressed }];
      return [{ connected: true, axes: [push(turn), -push(climb)], buttons, mapping: 'standard' } as unknown as Gamepad];
    };
  });

/** Counts the attacks from now on. Each lasts longer than the longest frame, and so does the pause after it. */
const countAttacks = (page: Page) =>
  page.evaluate(() => {
    const counter = window as unknown as { attacks: number };
    counter.attacks = 0;
    let wasIdle = true;
    const watch = () => {
      const isIdle = window.birdSimulator.getAttack().phase === 'idle';
      if (wasIdle && !isIdle) counter.attacks++;
      wasIdle = isIdle;
      requestAnimationFrame(watch);
    };
    watch();
  });
const attacks = (page: Page) => page.evaluate(() => (window as unknown as { attacks: number }).attacks);

/** Waits until the bird has flown this far, which is time in the game and not on the clock. */
async function flyOn(page: Page, metres: number): Promise<void> {
  const { x, z } = await birdState(page);
  await page.waitForFunction(
    ({ x, z, metres }) => {
      const bird = window.birdSimulator.getState();
      return Math.hypot(bird.x - x, bird.z - z) > metres;
    },
    { x, z, metres },
  );
}

test('a swoop startles the marked person, counts once apart from the hits and ends in flight', () =>
  playGame(async (page) => {
    await ignoreRealInput(page);
    await attackFirstTarget(page);
    const pecked = await page.waitForFunction(
      () => {
        const { people } = window.birdSimulator.getStreetLife();
        return people.find(({ reaction }) => reaction === 'startled');
      },
      undefined,
      { timeout: 40_000 },
    );
    await page.screenshot({ path: test.info().outputPath('pecked.png') });
    await expect(page.getByTestId('pecks')).toHaveText('1');
    const victim = (await pecked.jsonValue())!;
    expect(victim).toMatchObject({ provokedBy: 0, dirtyFor: 0 });
    expect(victim.peckSafeFor).toBeGreaterThan(8);

    await flyOn(page, 20);
    expect((await birdState(page)).mode).toBe('flying');
    const score = await page.evaluate(() => window.birdSimulator.getScore());
    expect(score).toMatchObject({ hits: 0, streak: 0, pecks: 1, lastHitPerson: -1 });
    await expect(page.getByTestId('hits')).toHaveText('0');
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('birdSimulator/profile/tester')!));
    expect(stored.best).toEqual({ hits: 0, streak: 0, pecks: 1 });
    await page.waitForFunction(
      (id) => window.birdSimulator.getStreetLife().people[id]!.reaction === 'none',
      victim.id,
      { timeout: 20_000 },
    );
  }));

test('every control attacks once per press, also while looking around, and drops nothing', () =>
  playGame(async (page) => {
    await ignoreRealInput(page);
    await fakePointerLock(page);
    await climbAboveRoofs(page);
    await countAttacks(page);
    const sendMouse = (...events: (readonly [type: string, button: number])[]) =>
      page.evaluate((events) => {
        for (const [type, button] of events) {
          document.body.dispatchEvent(new MouseEvent(type, { bubbles: true, button }));
        }
      }, events);

    // The first click captures the mouse and does nothing else.
    await sendMouse(['mousedown', 0], ['mouseup', 0], ['click', 0]);
    expect(await page.evaluate(() => document.pointerLockElement === document.body)).toBe(true);
    await flyOn(page, 10);
    expect(await attacks(page)).toBe(0);

    const holdButtons = (...held: number[]) =>
      page.evaluate((held) => {
        const buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: held.includes(i) }));
        navigator.getGamepads = () => [{ connected: true, axes: [0, 0, 0, 0], buttons, mapping: 'standard' } as unknown as Gamepad];
      }, held);
    // Nothing is ever released, so that a button that repeats would be noticed.
    const presses = {
      'left button': () => sendMouse(['mousedown', 0]),
      F: () => page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF' }))),
      'gamepad B': () => holdButtons(1),
      'right bumper while B is held': () => holdButtons(1, 5),
      'left button while the right one turns the view': () => sendMouse(['mousedown', 2], ['mousedown', 0]),
    };
    let expected = 0;
    for (const [name, press] of Object.entries(presses)) {
      await press();
      await expect.poll(() => attacks(page), name).toBe(++expected);
      await page.waitForFunction(() => {
        const { phase, cooldown } = window.birdSimulator.getAttack();
        return phase === 'idle' && cooldown === 0;
      });
      await flyOn(page, 10);
      expect(await attacks(page), name).toBe(expected);
    }
    const { drops, splats } = await page.evaluate(() => window.birdSimulator.getStreetLife());
    expect([...drops, ...splats]).toEqual([]);
    // High above everybody the beak only snaps.
    expect((await page.evaluate(() => window.birdSimulator.getScore())).pecks).toBe(0);
  }));
