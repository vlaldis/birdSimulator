import { expect, test, type Page } from '@playwright/test';
import { birdState, FULL_WINDOW, openGame, playAs, profileScreen, resizeWindow, withEmptyData } from './game';

const player = (page: Page, name: string) => profileScreen(page).locator('.player', { hasText: name });

/** Stores a best result for somebody, as if they had reached it. */
const setBest = (page: Page, key: string, hits: number, streak: number) =>
  page.evaluate(
    ([id, best]) => {
      const text = localStorage.getItem(id)!;
      localStorage.setItem(id, JSON.stringify({ ...JSON.parse(text), best }));
    },
    [`birdSimulator/profile/${key}`, { hits, streak }] as const,
  );

test('players are chosen by name, keep their best result after a restart and can be deleted', () =>
  withEmptyData(async (folder) => {
    await openGame(folder, async (page, app) => {
      const before = await birdState(page);
      await resizeWindow(app, page, FULL_WINDOW);
      await page.screenshot({ path: test.info().outputPath('first-start.png') });
      const field = profileScreen(page).getByLabel('Your name');
      // Letters that would steer, drop, peck and take off. Enter says why this is no name.
      await field.pressSequentially('dwef <');
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('name-error')).toBeVisible();
      expect(await birdState(page)).toEqual(before);

      await playAs(page, 'Anna');
      await expect.poll(async () => (await birdState(page)).z).toBeLessThan(before.z);
      expect((await birdState(page)).yaw).toBe(before.yaw);
      expect(await page.evaluate(() => document.pointerLockElement)).toBeNull();
      await setBest(page, 'anna', 7, 3);
    });

    await openGame(folder, async (page, app) => {
      await expect(player(page, 'Anna')).toContainText('7 hits, 3 in a row');
      await expect(player(page, 'Anna')).toContainText('today');
      await expect(player(page, 'Anna')).toBeFocused();
      await playAs(page, 'Jožko');

      // The name pauses the game, which goes on where it was.
      await page.getByTestId('player-name').click();
      await expect(profileScreen(page)).toBeVisible();
      const still = await birdState(page);
      await resizeWindow(app, page, FULL_WINDOW);
      await page.screenshot({ path: test.info().outputPath('players.png') });
      expect(await birdState(page)).toEqual(still);
      await profileScreen(page).getByRole('button', { name: 'Back to the game' }).click();
      await expect.poll(async () => (await birdState(page)).z).not.toBe(still.z);

      // Another player starts a new flight, without the screen in between.
      await page.evaluate(() => Object.assign(window, { old: true }));
      await page.getByTestId('player-name').click();
      await player(page, 'Anna').click();
      await page.waitForFunction(() => !('old' in window) && window.birdSimulator?.getCamera());
      await expect(page.getByTestId('player-name')).toHaveText('Anna');
      await expect(profileScreen(page)).toHaveCount(0);

      await page.getByTestId('player-name').click();
      await profileScreen(page).getByRole('button', { name: 'Delete Jožko' }).click();
      await expect(profileScreen(page)).toContainText('Delete Jožko and all their results? This cannot be undone.');
      await profileScreen(page).getByRole('button', { name: 'Delete Jožko' }).click();
      await expect(player(page, 'Anna')).toBeVisible();
      await expect(player(page, 'Jožko')).toHaveCount(0);
      expect(await page.evaluate(() => Object.keys(localStorage))).toEqual(['birdSimulator/profile/anna']);
    });
  }));
