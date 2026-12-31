import { _electron as electron, expect, test } from '@playwright/test';

test('the desktop game starts, renders and reacts to the keyboard', async () => {
  // Software rendering: CI machines have no GPU.
  const args = ['.', '--enable-unsafe-swiftshader'];
  if (process.platform === 'linux') args.push('--no-sandbox');
  const app = await electron.launch({ args });
  try {
    const page = await app.firstWindow();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await page.waitForFunction(() => window.birdSimulator !== undefined);
    const before = await page.evaluate(() => window.birdSimulator.getState());
    await page.keyboard.down('KeyW');
    await expect
      .poll(() => page.evaluate(() => window.birdSimulator.getState().y))
      .toBeGreaterThan(before.y + 1);
    await page.keyboard.up('KeyW');

    await page.screenshot({ path: test.info().outputPath('game.png') });
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});
