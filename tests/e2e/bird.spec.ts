import { test, type Page } from '@playwright/test';
import type { BirdState } from '../../src/sim/flight';
import { ignoreRealInput, playGame } from './game';

/** Holds a key until the bird flies as expected, then takes a picture. */
async function fly(page: Page, name: string, code: string, value: keyof BirdState, atLeast: number) {
  await page.evaluate((code) => window.dispatchEvent(new KeyboardEvent('keydown', { code })), code);
  await page.waitForFunction(
    ([value, atLeast]) => window.birdSimulator.getState()[value] * Math.sign(atLeast) >= Math.abs(atLeast),
    [value, atLeast] as const,
  );
  await page.screenshot({ path: test.info().outputPath(`${name}.png`) });
  await page.evaluate((code) => window.dispatchEvent(new KeyboardEvent('keyup', { code })), code);
}

test('the bird can be seen climbing, turning both ways and diving', () =>
  playGame(async (page) => {
    await ignoreRealInput(page);
    await page.screenshot({ path: test.info().outputPath('level.png') });
    // Above the roofs first, so that no building interrupts the turns.
    await fly(page, 'climb', 'KeyW', 'y', 40);
    await fly(page, 'right-turn', 'KeyD', 'turnRate', 1.8);
    await fly(page, 'left-turn', 'KeyA', 'turnRate', -1.8);
    await fly(page, 'dive', 'KeyS', 'pitch', -0.6);
  }));
