import { expect, test } from '@playwright/test';
import { birdState, FULL_WINDOW, playGame, resizeWindow } from './game';

test('the desktop game starts, renders and reacts to the keyboard', () =>
  playGame(async (page, app) => {
    // The game asks for the strongest graphics card, but tests have to draw the same on every computer.
    expect(await page.evaluate(() => window.birdSimulator.getGraphicsCard())).toContain('SwiftShader');

    const before = await birdState(page);
    await page.keyboard.down('KeyW');
    await expect.poll(async () => (await birdState(page)).y).toBeGreaterThan(before.y + 1);
    await page.keyboard.up('KeyW');

    await resizeWindow(app, page, FULL_WINDOW);
    await page.screenshot({ path: test.info().outputPath('game.png') });
  }));
