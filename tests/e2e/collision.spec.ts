import { expect, test } from '@playwright/test';
import { ignoreRealInput, playGame } from './game';

const BIRD_RADIUS = 0.2;

test('the bird hits a building but never gets inside', () =>
  playGame(async (page) => {
    await ignoreRealInput(page);
    // A faked gamepad keeps steering at one building, also after the hit.
    const closest = await page.evaluate((radius) => {
      const { getState, buildings } = window.birdSimulator;
      const target = buildings.find(({ x, z }) => x === 15 && z === -15)!;
      navigator.getGamepads = () => {
        const { x, y, z, yaw } = getState();
        const error = Math.atan2(target.x - x, z - target.z) - yaw;
        const turn = Math.max(-1, Math.min(1, 2 * Math.atan2(Math.sin(error), Math.cos(error))));
        return [{ connected: true, axes: [turn, y > target.height / 2 ? 0.7 : 0] } as unknown as Gamepad];
      };

      return new Promise<number>((resolve) => {
        let least = Infinity;
        let hitAt = Infinity;
        const watch = (now: number) => {
          const bird = getState();
          for (const { x, z, width, depth, height } of buildings) {
            const gap = Math.hypot(
              Math.max(Math.abs(bird.x - x) - width / 2, 0),
              Math.max(bird.y - height, 0),
              Math.max(Math.abs(bird.z - z) - depth / 2, 0),
            );
            least = Math.min(least, gap);
          }
          if (least < radius + 0.001) hitAt = Math.min(hitAt, now);
          if (now - hitAt > 1500) resolve(least);
          else requestAnimationFrame(watch);
        };
        requestAnimationFrame(watch);
      });
    }, BIRD_RADIUS);

    await page.screenshot({ path: test.info().outputPath('hit.png') });
    expect(closest).toBeGreaterThan(BIRD_RADIUS - 1e-6);
  }));
