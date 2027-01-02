import { expect, test } from '@playwright/test';
import { birdState, hint, ignoreRealInput, playGame } from './game';

const BIRD_RADIUS = 0.2;
const STAND_HEIGHT = 0.07;

test('the bird hits a building, falls to the street without getting inside and takes off again', () =>
  playGame(async (page) => {
    await ignoreRealInput(page);
    // A faked gamepad keeps steering at one building, also during the fall and on the ground.
    const gaps = await page.evaluate(() => {
      const { getState, buildings } = window.birdSimulator;
      const target = buildings.find(({ x, z }) => x === 15 && z === 15)!;
      navigator.getGamepads = () => {
        const { x, y, z, yaw } = getState();
        const error = Math.atan2(target.x - x, z - target.z) - yaw;
        const turn = Math.max(-1, Math.min(1, 2 * Math.atan2(Math.sin(error), Math.cos(error))));
        const climb = getState().mode === 'flying' && y > target.height / 2 ? 0.7 : 0;
        return [{ connected: true, axes: [turn, climb], buttons: [] } as unknown as Gamepad];
      };

      return new Promise<{ flying: number; after: number }>((resolve) => {
        const least = { flying: Infinity, after: Infinity };
        let landedAt = Infinity;
        const watch = (now: number) => {
          const bird = getState();
          for (const { x, z, width, depth, height, base = -Infinity } of buildings) {
            const gap = Math.hypot(
              Math.max(Math.abs(bird.x - x) - width / 2, 0),
              Math.max(bird.y - height, base - bird.y, 0),
              Math.max(Math.abs(bird.z - z) - depth / 2, 0),
            );
            const phase = bird.mode === 'flying' ? 'flying' : 'after';
            least[phase] = Math.min(least[phase], gap);
          }
          if (bird.mode === 'walking') landedAt = Math.min(landedAt, now);
          if (now - landedAt > 1500) resolve(least);
          else requestAnimationFrame(watch);
        };
        requestAnimationFrame(watch);
      });
    });

    await page.screenshot({ path: test.info().outputPath('hit.png') });
    expect(await birdState(page)).toMatchObject({ mode: 'walking', y: STAND_HEIGHT });
    expect(gaps.flying).toBeGreaterThan(BIRD_RADIUS - 1e-6);
    expect(gaps.after).toBeGreaterThan(0);

    const groundHint = hint(page);
    await expect(groundHint).toHaveCSS('opacity', '1');
    await expect(groundHint).toContainText('take off');
    await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' })));
    await expect.poll(async () => (await birdState(page)).mode).toBe('flying');
    // The bird flies low and has not landed by itself yet.
    await expect(groundHint).toHaveText('Hold down near the ground: land');
  }));
