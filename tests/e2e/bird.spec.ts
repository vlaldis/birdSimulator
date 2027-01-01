import { expect, test, type Page } from '@playwright/test';
import type { BirdMode } from '../../src/sim/flight';
import { birdState, ignoreRealInput, playGame } from './game';

/**
 * Takes a picture and checks that the bird is in it, by the share of its own colours around the place where the camera
 * keeps it. A shop front can be navy and a roof garden green, but only the bird brings both colours there.
 */
async function photographBird(page: Page, name: string) {
  const picture = await page.screenshot({ path: test.info().outputPath(`${name}.png`) });
  const share = await page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes]));
    const size = Math.round(image.height * 0.24);
    const context = new OffscreenCanvas(size, size).getContext('2d')!;
    context.drawImage(image, (size - image.width) / 2, size / 2 - image.height * 0.57);
    const { data } = context.getImageData(0, 0, size, size);
    let green = 0;
    let navy = 0;
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
      if (g > 90 && g > 1.5 * r && g > 1.8 * b) green++;
      if (b > 60 && b < 140 && b > 1.6 * r && b > 1.5 * g) navy++;
    }
    return { green: green / size ** 2, navy: navy / size ** 2 };
  }, picture.toString('base64'));
  expect(share.green, `green body in ${name}.png`).toBeGreaterThan(0.005);
  expect(share.navy, `navy flight feathers in ${name}.png`).toBeGreaterThan(0.005);
}

const press = (page: Page, code: string) =>
  page.evaluate((code) => window.dispatchEvent(new KeyboardEvent('keydown', { code })), code);
const release = (page: Page, code: string) =>
  page.evaluate((code) => window.dispatchEvent(new KeyboardEvent('keyup', { code })), code);
const waitForMode = (page: Page, mode: BirdMode) =>
  page.waitForFunction((mode) => window.birdSimulator.getState().mode === mode, mode);

/** In flight the bird tucks its wings for a moment in every bounce and hides the navy, so one of a few pictures has to do. */
async function photographFlight(page: Page, name: string) {
  for (let tries = 4; tries > 0; tries--) {
    try {
      return await photographBird(page, name);
    } catch (error) {
      if (tries === 1) throw error;
      await page.waitForTimeout(170);
    }
  }
}

/** Holds a key until the bird flies as expected, then takes a picture. */
async function fly(page: Page, name: string, code: string, value: 'y' | 'pitch' | 'turnRate', atLeast: number) {
  await press(page, code);
  await page.waitForFunction(
    ([value, atLeast]) => window.birdSimulator.getState()[value] * Math.sign(atLeast) >= Math.abs(atLeast),
    [value, atLeast] as const,
  );
  // A dive shows the dark underside instead of these colours.
  if (name === 'dive') await page.screenshot({ path: test.info().outputPath('dive.png') });
  else if (await page.evaluate(() => window.birdSimulator.getState().mode === 'flying')) await photographFlight(page, name);
  else await photographBird(page, name);
  await release(page, code);
}

test('the bird can be seen climbing, turning both ways and diving', () =>
  playGame(async (page) => {
    await ignoreRealInput(page);
    await photographFlight(page, 'level');
    // Above the roofs first, so that no building interrupts the turns.
    await fly(page, 'climb', 'KeyW', 'y', 40);
    await fly(page, 'right-turn', 'KeyD', 'turnRate', 1.8);
    await fly(page, 'left-turn', 'KeyA', 'turnRate', -1.8);
    await fly(page, 'dive', 'KeyS', 'pitch', -0.6);
  }));

test('the bird lands on the street while S is held and takes off again', () =>
  playGame(async (page) => {
    await ignoreRealInput(page);
    await press(page, 'KeyS');
    await waitForMode(page, 'landing');
    await page.screenshot({ path: test.info().outputPath('landing.png') });
    await waitForMode(page, 'walking');
    const landed = await birdState(page);
    expect(landed.y).toBeCloseTo(0.07);
    // Still held, and the bird does not walk back.
    await page.waitForTimeout(700);
    expect((await birdState(page)).speed).toBeGreaterThan(-0.01);
    await page.screenshot({ path: test.info().outputPath('landed.png') });
    await release(page, 'KeyS');
    await press(page, 'Space');
    await waitForMode(page, 'flying');
  }));

test('the bird can be seen falling, standing, walking and taking off', () =>
  playGame(async (page) => {
    await ignoreRealInput(page);
    const picture = (name: string) => page.screenshot({ path: test.info().outputPath(`${name}.png`) });

    // A slight turn, and the bird flies straight into a house beside the street.
    await press(page, 'KeyD');
    await page.waitForFunction(() => window.birdSimulator.getState().yaw > 0.4);
    await release(page, 'KeyD');
    await waitForMode(page, 'falling');
    await picture('hit');
    await page.waitForFunction(() => {
      const { mode, landsIn } = window.birdSimulator.getState();
      return mode === 'falling' && landsIn < 0.9;
    });
    await picture('fall');
    await waitForMode(page, 'walking');
    await picture('landing');
    // Until the bird has come to its senses.
    await page.waitForTimeout(2200);
    await photographBird(page, 'standing');
    await fly(page, 'turning-on-the-spot', 'KeyA', 'turnRate', -2.3);
    await press(page, 'KeyW');
    await page.waitForTimeout(700);
    await photographBird(page, 'walking');
    await release(page, 'KeyW');
    await press(page, 'Space');
    await waitForMode(page, 'takingOff');
    await page.waitForTimeout(300);
    await photographBird(page, 'take-off');
    await waitForMode(page, 'flying');
    await photographFlight(page, 'flying-again');
  }));
