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
  // A double click as the browser counts it, and then the repeats of the held key.
  await page.mouse.click(...middle, { clickCount: 2 });
  await expect(profileScreen(page)).toHaveCount(0);
  for (let repeat = 0; repeat < 5; repeat++) await page.keyboard.down('KeyD');
  // Half a second in the game for either to show.
  const age = () => page.evaluate(() => window.birdSimulator.getAttack().age);
  const from = await age();
  await expect.poll(age).toBeGreaterThan(from + 0.5);
  expect.soft(await page.evaluate(() => document.pointerLockElement === document.body)).toBe(false);
  expect.soft((await birdState(page)).yaw).toBe(yaw);
  await page.keyboard.up('KeyD');
});

test('the way back to the game stays when the player could not be stored', async ({ page }) => {
  await openPlayers(page);
  await playAs(page, 'Anna');
  await page.evaluate(() => localStorage.clear());
  for (const goBack of [
    () => page.keyboard.press('Escape'),
    () => profileScreen(page).getByRole('button', { name: 'Back to the game' }).click(),
  ]) {
    await page.getByTestId('player-name').click();
    await expect(profileScreen(page)).toBeVisible();
    await goBack();
    await expect(profileScreen(page)).toHaveCount(0);
    const { z } = await birdState(page);
    await expect.poll(async () => (await birdState(page)).z).not.toBe(z);
  }
});

test('a quick Enter goes back to the flight of a player for whom there is no room', async ({ page }) => {
  await openPlayers(page, { 'birdSimulator/profile/ben': record('Ben', 4, '2027-01-01T10:00:00.000Z') });
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('Full', 'QuotaExceededError');
    };
  });
  await playAs(page, 'Anna');
  await page.evaluate(() => Object.assign(window, { same: true }));
  await page.getByTestId('player-name').click();
  await expect(profileScreen(page).getByRole('button', { name: 'Back to the game' })).toBeFocused();
  await expect(player(page, 'Ben')).toContainText('Best: 4 hits');
  await page.keyboard.press('Enter');
  await expect(profileScreen(page)).toHaveCount(0);
  await expect(page.getByTestId('player-name')).toHaveText('Anna');
  expect(await page.evaluate(() => 'same' in window)).toBe(true);
});

test('a damaged record under an impossible name can only be deleted', async ({ page }) => {
  await openPlayers(page, { 'birdSimulator/profile/x<y': '{oops' });
  await player(page, 'x<y').click({ force: true });
  await expect(page.getByTestId('profile-problem')).toHaveText('This player is damaged and cannot be opened, only deleted.');
  await profileScreen(page).getByRole('button', { name: 'Delete x<y' }).click();
  await profileScreen(page).getByRole('button', { name: 'Delete x<y' }).click();
  await expect(profileScreen(page).getByLabel('Your name')).toBeVisible();
});

test('keys do not reach the player screen behind the message about lost graphics', async ({ page }) => {
  await openPlayers(page, {
    'birdSimulator/profile/anna': record('Anna', 1, '2027-01-02T10:00:00.000Z'),
    'birdSimulator/profile/ben': record('Ben', 4, '2027-01-01T10:00:00.000Z'),
  });
  await expect(player(page, 'Anna')).toBeFocused();
  const setContext = (lost: boolean) =>
    page.evaluate((lost) => {
      const holder = window as unknown as { extension?: WEBGL_lose_context };
      holder.extension ??= document.querySelector('canvas')!.getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
      if (lost) holder.extension.loseContext();
      else holder.extension.restoreContext();
    }, lost);
  await setContext(true);
  await expect(page.getByTestId('message').getByRole('button')).toBeFocused();
  for (const key of ['ArrowDown', 'Tab', 'Escape']) await page.keyboard.press(key);
  await setContext(false);
  await expect(page.getByTestId('message')).toHaveCount(0);
  await expect(player(page, 'Anna')).toBeFocused();

  await setContext(true);
  await expect(page.getByTestId('message')).toBeVisible();
  await page.evaluate(() => Object.assign(window, { old: true }));
  await page.keyboard.press('Enter');
  // A new page that asks again: nobody was chosen.
  await page.waitForFunction(() => !('old' in window) && window.birdSimulator?.getCamera());
  await expect(profileScreen(page)).toBeVisible();
});

const WIDE_NAME = 'WWWWWWWWWWWWWWWWWWWW';
for (const size of [{ width: 360, height: 640 }, { width: 640, height: 360 }]) {
  test(`the longest name and a huge result fit at ${size.width} x ${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    const huge = { version: 1, name: WIDE_NAME, lastPlayed: '2026-01-01T10:00:00.000Z', best: { hits: Number.MAX_SAFE_INTEGER, streak: Number.MAX_SAFE_INTEGER, pecks: Number.MAX_SAFE_INTEGER } };
    await openPlayers(page, {
      'birdSimulator/profile/wwwwwwwwwwwwwwwwwwww': JSON.stringify(huge),
      'birdSimulator/profile/mmmmmmmmmmmmmmmmmmmm': '{oops',
    });
    await page.screenshot({ path: test.info().outputPath('long-list.png') });
    const cut = await player(page, WIDE_NAME).evaluate((row) =>
      [row, ...row.querySelectorAll('span')].filter((part) => part.scrollWidth > part.clientWidth + 1 && getComputedStyle(part).display !== 'inline').map((part) => part.className),
    );
    expect(cut).toEqual([]);
    await player(page, 'mmmmmmmmmmmmmmmmmmmm').click();
    await expect(page.getByTestId('player-name')).toBeVisible();
    await page.getByTestId('note').getByRole('button', { name: 'Close' }).first().click();
    await expect(page.getByTestId('note')).toContainText('damaged');
    await page.screenshot({ path: test.info().outputPath('long-note.png') });
    const note = (await page.getByTestId('note').boundingBox())!;
    const hint = (await page.getByTestId('hint').boundingBox())!;
    expect(note.y + note.height).toBeLessThan(hint.y);
  });
}

for (const size of [{ width: 1280, height: 720 }, { width: 640, height: 360 }, { width: 360, height: 640 }]) {
  test(`both numbers keep clear of everything else at ${size.width} x ${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await openPlayers(page);
    await playAs(page, WIDE_NAME);
    for (const [hits, pecks, streak] of [['12', '34', ''], ['888', '888', '888 in a row!']] as const) {
      // The panel writes only when a number changes, so these stay.
      await page.evaluate(
        (texts) => {
          for (const [id, text] of Object.entries(texts)) {
            const element = document.querySelector<HTMLElement>(`[data-testid=${id}]`)!;
            element.textContent = text;
            if (id === 'streak') element.style.display = text ? 'inline-block' : 'none';
          }
        },
        { hits, pecks, streak },
      );
      // The notes follow the height of the panel.
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      await page.screenshot({ path: test.info().outputPath(`score-${hits}.png`) });
      const boxOf = async (id: string) => (await page.getByTestId(id).boundingBox())!;
      // The small picture of the last person, as `splat-cam.ts` places it.
      const side = Math.min(420, Math.max(170, 0.36 * Math.min(size.width, size.height)));
      const others = {
        name: await boxOf('player-name'),
        note: await boxOf('note'),
        hint: await boxOf('hint'),
        picture: { x: size.width - 20 - side, y: 62, width: side, height: side },
      };
      for (const part of ['score', ...(streak ? ['streak'] : [])]) {
        const box = await boxOf(part);
        const touched = Object.entries(others).filter(
          ([, other]) =>
            box.x < other.x + other.width && other.x < box.x + box.width && box.y < other.y + other.height && other.y < box.y + box.height,
        );
        expect(touched.map(([name]) => name), part).toEqual([]);
      }
      const note = others.note;
      expect(note.y + note.height).toBeLessThan(others.hint.y);
    }
  });
}
