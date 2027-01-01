import { expect, test, type Page } from '@playwright/test';
import { climbAboveRoofs, fakePointerLock, ignoreRealInput, playGame } from './game';

/** Everything dropped so far: in the air, on the ground or on somebody. */
const dropped = (page: Page) =>
  page.evaluate(() => {
    const { drops, splats } = window.birdSimulator.getStreetLife();
    return drops.length + splats.length + window.birdSimulator.getScore().hits;
  });

/** From then on a second drop from the same press could appear: a drop needs 0.5 s to get this fast. */
const waitForCooldown = (page: Page) =>
  page.waitForFunction(() => window.birdSimulator.getStreetLife().drops.every(({ vy }) => vy < -6));

/** A faked gamepad flies along the street at this height, steers over people and presses X when a drop would hit one. */
const startAutopilot = (page: Page, height: number) =>
  page.evaluate((height) => {
    const GRAVITY = 12;
    const clamp = (value: number, limit: number) => Math.min(limit, Math.max(-limit, value));
    navigator.getGamepads = () => {
      const bird = window.birdSimulator.getState();
      const { people, drops } = window.birdSimulator.getStreetLife();
      const forward = Math.cos(bird.pitch) * bird.speed;
      const [vx, vy, vz] = [Math.sin(bird.yaw) * forward, Math.sin(bird.pitch) * bird.speed, -Math.cos(bird.yaw) * forward];
      // Until the drop is at the height of a chest.
      const seconds = (vy + Math.sqrt(vy * vy + 2 * GRAVITY * Math.max(0, bird.y - 1))) / GRAVITY;
      const targets = people
        .filter((person) => person.dirtyFor === 0)
        .map((person) => ({
          x: person.x + Math.sin(person.yaw) * person.speed * seconds,
          z: person.z - Math.cos(person.yaw) * person.speed * seconds,
        }))
        // In this street, with room between the bird and the walls.
        .filter(({ x }) => Math.abs(x) < 5.9);
      const landing = { x: bird.x + vx * seconds, z: bird.z + vz * seconds };
      const willHit = targets.some(({ x, z }) => Math.hypot(x - landing.x, z - landing.z) < 0.4);

      const next = targets.filter(({ z }) => z < landing.z).sort((a, b) => b.z - a.z)[0];
      const yaw = clamp(((next?.x ?? 0) - bird.x) / 15, 0.4);
      const turn = clamp(3 * (yaw - bird.yaw), 1);
      const climb = clamp((height - bird.y) / 6, 0.6);
      // Through the dead zone and the curve of the stick.
      const push = (value: number) => Math.sign(value) * (0.15 + 0.85 * Math.sqrt(Math.abs(value)));
      // One drop at a time, so that the button is released after every press.
      const buttons = [0, 1, 2].map((button) => ({ pressed: button === 2 && willHit && drops.length === 0 }));
      return [{ connected: true, axes: [push(turn), -push(climb)], buttons, mapping: 'standard' } as unknown as Gamepad];
    };
  }, height);

test('a drop on a person counts, outrages them and shows them in a small picture', () =>
  playGame(async (page) => {
    await ignoreRealInput(page);
    await expect(page.getByTestId('hits')).toHaveText('0');
    await expect(page.getByTestId('splat-cam')).toBeHidden();
    await startAutopilot(page, 18);

    const hit = await page.waitForFunction(
      () => {
        const { people } = window.birdSimulator.getStreetLife();
        const score = window.birdSimulator.getScore();
        return score.hits > 0 ? { score, victim: people.find(({ id }) => id === score.lastHitPerson)! } : null;
      },
      undefined,
      { timeout: 40_000 },
    );
    await expect(page.getByTestId('splat-cam')).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('hit.png') });
    const { score, victim } = (await hit.jsonValue())!;
    expect(score.streak).toBe(1);
    expect(victim).toMatchObject({ reaction: 'outraged', dirtyFor: expect.closeTo(45, 0) });
    await expect(page.getByTestId('hits')).toHaveText(/^[1-9]\d*$/);
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('birdSimulator/profile/tester')!));
    expect(stored.best).toMatchObject({ hits: expect.any(Number), streak: expect.any(Number) });
    expect(stored.best.hits).toBeGreaterThanOrEqual(1);

    // Straight on and without the button: the picture closes by itself.
    await page.evaluate(() => (navigator.getGamepads = () => []));
    await expect(page.getByTestId('splat-cam')).toBeHidden({ timeout: 15_000 });
  }));

test('the keyboard and the gamepad drop once per press, and the mouse does not', () =>
  playGame(async (page) => {
    await ignoreRealInput(page);
    await fakePointerLock(page);
    await climbAboveRoofs(page);
    // From up here the ring lies below the picture, so the badge at the edge stands in for it.
    await expect(page.getByTestId('aim')).toBeVisible();
    const sendMouse = (...events: (readonly [type: string, button: number])[]) =>
      page.evaluate((events) => {
        for (const [type, button] of events) {
          document.body.dispatchEvent(new MouseEvent(type, { bubbles: true, button }));
        }
      }, events);
    const LEFT_CLICK = [['mousedown', 0], ['mouseup', 0], ['click', 0]] as const;

    // The first click captures the mouse.
    await sendMouse(...LEFT_CLICK);
    expect(await page.evaluate(() => document.pointerLockElement === document.body)).toBe(true);
    await sendMouse(...LEFT_CLICK);
    await page.waitForTimeout(500);
    expect(await dropped(page)).toBe(0);

    const holdButtons = (...held: number[]) =>
      page.evaluate((held) => {
        const buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: held.includes(i) }));
        navigator.getGamepads = () => [{ connected: true, axes: [0, 0, 0, 0], buttons, mapping: 'standard' } as unknown as Gamepad];
      }, held);
    const presses = {
      E: () => page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE' }))),
      'gamepad X': () => holdButtons(2),
      'right trigger while X is held': () => holdButtons(2, 7),
    };
    let expected = 0;
    for (const [name, press] of Object.entries(presses)) {
      await press();
      await expect.poll(() => dropped(page), name).toBe(++expected);
      await waitForCooldown(page);
      await page.waitForTimeout(300);
      expect(await dropped(page), name).toBe(expected);
    }
  }));
