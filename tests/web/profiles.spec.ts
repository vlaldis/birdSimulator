import { expect, test, type Page } from '@playwright/test';
import { birdState, playAs, profileScreen } from '../e2e/game';

const player = (page: Page, name: string) => profileScreen(page).locator('.player', { hasText: name });
const record = (name: string, hits: number, lastPlayed: string) =>
  JSON.stringify({ version: 1, name, lastPlayed, best: { hits, streak: 1 } });

/** Opens the page with these texts in its storage, up to the player screen. */
async function openPlayers(page: Page, texts: Record<string, string> = {}): Promise<void> {
  await page.addInitScript((texts) => {
    // Only the first time: a reload has to find what the game has stored.
    if (localStorage.getItem('seeded')) return;
    for (const [key, text] of Object.entries({ seeded: '1', ...texts })) localStorage.setItem(key, text);
  }, texts);
  await page.goto('');
  await expect(profileScreen(page)).toBeVisible();
  await page.addStyleTag({ content: '#title.leaving { display: none; }' });
}

test('a player survives a reload, which asks again who is playing', async ({ page }) => {
  await openPlayers(page);
  await playAs(page, 'Anna');
  await page.reload();
  await expect(player(page, 'Anna')).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('players.png') });
  // The one who played last is preselected.
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('player-name')).toHaveText('Anna');
});

test('a player cannot be opened or deleted while another tab has them', async ({ page, context }) => {
  await openPlayers(page);
  await playAs(page, 'Anna');
  const second = await context.newPage();
  await second.goto('');
  await player(second, 'Anna').click();
  await expect(second.getByTestId('profile-problem')).toHaveText('Anna is already playing in another window.');
  await second.screenshot({ path: test.info().outputPath('taken.png') });
  await profileScreen(second).getByRole('button', { name: 'Delete Anna' }).click();
  await profileScreen(second).getByRole('button', { name: 'Delete Anna' }).click();
  await expect(second.getByTestId('profile-problem')).toHaveText('Anna is already playing in another window.');
  await page.close();
  await player(second, 'Anna').click();
  await expect(second.getByTestId('player-name')).toHaveText('Anna');
});

test('the game runs without storage and says so', async ({ page }) => {
  await page.addInitScript(() => {
    for (const name of ['localStorage', 'sessionStorage']) {
      Object.defineProperty(window, name, {
        get() {
          throw new DOMException('Blocked', 'SecurityError');
        },
      });
    }
  });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('');
  await expect(profileScreen(page)).toContainText(
    'This browser does not let the game store anything. Your player will be gone when you close the page.',
  );
  await playAs(page, 'Anna');
  const before = await birdState(page);
  await expect.poll(async () => (await birdState(page)).z).not.toBe(before.z);
  expect(errors).toEqual([]);
});

test('damaged and newer records do not stop the game', async ({ page }) => {
  await openPlayers(page, {
    'birdSimulator/profile/anna': '{oops',
    'birdSimulator/profile/eva': '{"version":2}',
    'birdSimulator/profile/ben': record('Ben', 4, '2027-01-01T10:00:00.000Z'),
  });
  await expect(player(page, 'Ben')).toBeFocused();
  await page.screenshot({ path: test.info().outputPath('records.png') });
  await player(page, 'eva').click({ force: true });
  await expect(page.getByTestId('profile-problem')).toHaveText('Reload the page to get the newer version.');
  await expect(profileScreen(page).getByRole('button', { name: 'Delete eva' })).toHaveCount(0);
  await player(page, 'anna').click();
  await expect(page.getByTestId('player-name')).toHaveText('anna');
  // The note about slow drawing comes first.
  await page.getByTestId('note').getByRole('button', { name: 'Close' }).first().click();
  await expect(page.getByTestId('note')).toContainText('were damaged');
  const texts = await page.evaluate(() => ({ ...localStorage }));
  expect(texts).toMatchObject({ 'birdSimulator/damaged/anna': '{oops', 'birdSimulator/profile/eva': '{"version":2}' });
});

test('a gamepad chooses a player without doing anything in the game', async ({ page }) => {
  await openPlayers(page, {
    'birdSimulator/profile/anna': record('Anna', 1, '2027-01-02T10:00:00.000Z'),
    'birdSimulator/profile/ben': record('Ben', 4, '2027-01-01T10:00:00.000Z'),
  });
  await expect(player(page, 'Anna')).toBeFocused();
  const hold = (...buttons: number[]) =>
    page.evaluate((held) => {
      const buttons = Array.from({ length: 17 }, (_, index) => ({ pressed: held.includes(index) }));
      const pad = { connected: true, axes: [0, 0, 0, 0], buttons, mapping: 'standard' };
      navigator.getGamepads = () => [pad] as unknown as Gamepad[];
    }, buttons);
  await hold(13);
  await expect(player(page, 'Ben')).toBeFocused();
  await hold();
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await hold(0);
  await expect(page.getByTestId('player-name')).toHaveText('Ben');
  expect(await page.evaluate(() => window.birdSimulator.getState().mode)).toBe('flying');
});

test('a player who is playing goes on after the graphics were lost', async ({ page }) => {
  await openPlayers(page);
  await playAs(page, 'Anna');
  await page.evaluate(() => {
    Object.assign(window, { old: true });
    document.querySelector('canvas')!.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext();
  });
  await expect(page.getByTestId('message')).toBeVisible();
  await page.keyboard.press('Space');
  await page.waitForFunction(() => !('old' in window) && window.birdSimulator?.getCamera());
  await expect(page.getByTestId('player-name')).toHaveText('Anna');
});

test('a second click or a key still held after the choice does nothing in the game', async ({ page }) => {
  await openPlayers(page);
  await playAs(page, 'Anna');
  await page.getByTestId('player-name').click();
  const box = (await profileScreen(page).getByRole('button', { name: 'Back to the game' }).boundingBox())!;
  const middle = [box.x + box.width / 2, box.y + box.height / 2] as const;
  await page.keyboard.down('KeyD');
  const { yaw } = await birdState(page);
  await page.mouse.click(...middle);
  await expect(profileScreen(page)).toHaveCount(0);
  // The second half of a double click, and the repeats of the held key.
  await page.mouse.click(...middle);
  for (let repeat = 0; repeat < 5; repeat++) await page.keyboard.down('KeyD');
  // Half a second in the game for either to show.
  const age = () => page.evaluate(() => window.birdSimulator.getAttack().age);
  const from = await age();
  await expect.poll(age).toBeGreaterThan(from + 0.5);
  expect.soft(await page.evaluate(() => document.pointerLockElement === document.body)).toBe(false);
  expect.soft((await birdState(page)).yaw).toBe(yaw);
  await page.keyboard.up('KeyD');
});
