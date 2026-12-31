import { expect, test } from '@playwright/test';
import { birdState, playGame } from './game';

test('the desktop game starts, renders and reacts to the keyboard', () =>
  playGame(async (page) => {
    const before = await birdState(page);
    await page.keyboard.down('KeyW');
    await expect.poll(async () => (await birdState(page)).y).toBeGreaterThan(before.y + 1);
    await page.keyboard.up('KeyW');

    await page.screenshot({ path: test.info().outputPath('game.png') });
  }));
