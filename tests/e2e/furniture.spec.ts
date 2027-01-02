import { expect, test, type Page } from '@playwright/test';
import { birdState, controlTime, ignoreRealInput, playGame } from './game';

/**
 * A faked gamepad flies along the street at the start, over the strip where its furniture stands: `x` metres from the
 * middle of the road and at this height. With `drops` it also presses X over one tree, when nobody is close, and then
 * over everybody who sits on a bench.
 */
const flyOverFurniture = (page: Page, route: { x: number; height: number; drops: boolean }) =>
  page.evaluate(({ x, height, drops }) => {
    const GRAVITY = 12;
    const { getState, getStreetLife, buildings } = window.birdSimulator;
    const clamp = (value: number, limit: number) => Math.min(limit, Math.max(-limit, value));
    // Through the dead zone and the curve of the stick.
    const push = (value: number) => Math.sign(value) * (0.15 + 0.85 * Math.sqrt(Math.abs(value)));
    // Lamps are thinner than trunks.
    const trees = buildings.filter((solid) => solid.post && solid.width === 0.3 && Math.abs(solid.x - x) < 1);
    navigator.getGamepads = () => {
      const bird = getState();
      const turn = clamp(3 * (clamp((x - bird.x) / 12, 0.4) - bird.yaw), 1);
      const climb = clamp((height - bird.y) / 6, 0.6);
      let pressed = false;
      if (drops) {
        const { people, splats, drops: falling } = getStreetLife();
        const forward = Math.cos(bird.pitch) * bird.speed;
        const vy = Math.sin(bird.pitch) * bird.speed;
        const seconds = (vy + Math.sqrt(vy * vy + 2 * GRAVITY * bird.y)) / GRAVITY;
        const landing = { x: bird.x + Math.sin(bird.yaw) * forward * seconds, z: bird.z - Math.cos(bird.yaw) * forward * seconds };
        const isNear = (place: { x: number; z: number }, metres: number) =>
          Math.hypot(place.x - landing.x, place.z - landing.z) < metres;
        const isOverTree = splats.length === 0 && trees.some((tree) => isNear(tree, 0.8)) && !people.some((person) => isNear(person, 6));
        const isOverBench = splats.length > 0 && people.some((person) => person.seat >= 0 && person.dirtyFor === 0 && isNear(person, 1));
        pressed = falling.length === 0 && (isOverTree || isOverBench);
      }
      const buttons = [0, 1, 2].map((button) => ({ pressed: button === 2 && pressed }));
      return [{ connected: true, axes: [push(turn), -push(climb)], buttons, mapping: 'standard' } as unknown as Gamepad];
    };
  }, route);

test('the bird falls when it hits a trunk or a lamp, and lands beside it', () =>
  playGame(async (page) => {
    await ignoreRealInput(page);
    const clock = await controlTime(page);
    // Lower than the lamps, which are 3.6 m high.
    await flyOverFurniture(page, { x: 3.9, height: 2, drops: false });
    await clock.playUntil({ mode: 'falling' });
    const hit = await page.evaluate(() => {
      const { getState, buildings } = window.birdSimulator;
      const { x, y, z } = getState();
      const gapTo = (solid: (typeof buildings)[number]) =>
        Math.hypot(
          Math.max(Math.abs(x - solid.x) - solid.width / 2, 0),
          Math.max(y - solid.height, (solid.base ?? -Infinity) - y, 0),
          Math.max(Math.abs(z - solid.z) - solid.depth / 2, 0),
        );
      const nearest = buildings.reduce((a, b) => (gapTo(a) < gapTo(b) ? a : b));
      return { post: nearest.post, gap: gapTo(nearest) };
    });
    await page.screenshot({ path: test.info().outputPath('post.png') });
    expect(hit.post).toBe(true);
    // One picture can already be a few steps into the fall, but never inside the post.
    expect(hit.gap).toBeGreaterThan(0);
    expect(hit.gap).toBeLessThan(1.5);

    await clock.play();
    await expect.poll(async () => (await birdState(page)).mode).toBe('walking');
    expect((await birdState(page)).y).toBeLessThan(1);
  }));

test('a drop falls through foliage, and another one makes somebody on a bench jump up and sit down again', () => {
  // The first bench with somebody after that tree is 15 s of flight away, and a slow computer needs longer for that.
  test.setTimeout(120_000);
  return playGame(async (page) => {
    await ignoreRealInput(page);
    const sitters = await page.evaluate(() => window.birdSimulator.getStreetLife().people.filter(({ seat }) => seat >= 0));
    await flyOverFurniture(page, { x: 3.8, height: 12, drops: true });

    const splat = await page.waitForFunction(() => window.birdSimulator.getStreetLife().splats[0], undefined, { timeout: 40_000 });
    const { x, y, z } = (await splat.jsonValue())!;
    // On the ground under the crown, which is at least 1 m wide to every side.
    expect(y).toBeCloseTo(0, 6);
    const toTrunk = await page.evaluate(
      ({ x, z }) => {
        const trees = window.birdSimulator.buildings.filter(({ post, width }) => post && width === 0.3);
        return Math.min(...trees.map((tree) => Math.hypot(tree.x - x, tree.z - z)));
      },
      { x, z },
    );
    expect(toTrunk).toBeLessThan(1);

    const hit = await page.waitForFunction(
      () => window.birdSimulator.getStreetLife().people.find(({ seat, reaction }) => seat >= 0 && reaction === 'outraged'),
      undefined,
      { timeout: 60_000 },
    );
    await page.screenshot({ path: test.info().outputPath('sitter.png') });
    const victim = (await hit.jsonValue())!;
    const seatedAgain = await page.waitForFunction(
      (id) => {
        const person = window.birdSimulator.getStreetLife().people[id]!;
        return person.reaction === 'none' ? person : null;
      },
      victim.id,
      { timeout: 20_000 },
    );
    const before = sitters.find(({ id }) => id === victim.id)!;
    const { dirtyFor, ...after } = (await seatedAgain.jsonValue())!;
    expect(dirtyFor).toBeGreaterThan(0);
    expect(after).toMatchObject({ seat: before.seat, x: before.x, z: before.z, yaw: before.yaw, speed: 0, provokedBy: 0 });
  });
});
