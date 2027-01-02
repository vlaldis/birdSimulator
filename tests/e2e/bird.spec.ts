import { expect, test, type Page } from '@playwright/test';
import { birdState, controlTime, ignoreRealInput, playGame, type Moment } from './game';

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

/**
 * A faked gamepad keeps steering at the nearest house ahead that is clearly higher than the bird, however few pictures
 * the computer draws. Over a lower one the bird could drop onto the roof, and that fall can be over between two pictures.
 */
const steerAtTallHouse = (page: Page) =>
  page.evaluate(() => {
    const { getState, buildings } = window.birdSimulator;
    const start = getState();
    const metresAhead = ({ x, z }: { x: number; z: number }) =>
      Math.sin(start.yaw) * (x - start.x) - Math.cos(start.yaw) * (z - start.z);
    const distance = ({ x, z }: { x: number; z: number }) => Math.hypot(x - start.x, z - start.z);
    const target = buildings
      .filter((house) => house.width > 5 && house.height > start.y + 2 && metresAhead(house) > 20)
      .reduce((a, b) => (distance(a) < distance(b) ? a : b));
    navigator.getGamepads = () => {
      const { x, z, yaw } = getState();
      const error = Math.atan2(target.x - x, z - target.z) - yaw;
      const turn = Math.max(-1, Math.min(1, 2 * Math.atan2(Math.sin(error), Math.cos(error))));
      return [{ connected: true, axes: [turn, 0], buttons: [] } as unknown as Gamepad];
    };
  });

type Clock = Awaited<ReturnType<typeof controlTime>>;

/**
 * In flight the bird tucks its wings for a moment in every bounce and hides the navy, so one of a few pictures has to
 * do. Together they span more than one bounce, which takes 0.74 s.
 */
async function photographFlight(page: Page, clock: Clock, name: string) {
  for (let tries = 4; tries > 0; tries--) {
    try {
      return await photographBird(page, name);
    } catch (error) {
      if (tries === 1) throw error;
      await clock.playUntil({ mode: 'flying', after: 0.4 });
    }
  }
}

/** Holds a key until the bird moves as expected, then takes a picture. The game stays stopped. */
async function photographMove(page: Page, clock: Clock, name: string, code: string, moment: Moment) {
  await press(page, code);
  await clock.playUntil(moment);
  // A dive shows the dark underside instead of these colours.
  if (name === 'dive') await page.screenshot({ path: test.info().outputPath('dive.png') });
  else if ((await birdState(page)).mode === 'flying') await photographFlight(page, clock, name);
  else await photographBird(page, name);
  await release(page, code);
}

test('the bird can be seen climbing, turning both ways and diving', () =>
  playGame(async (page) => {
    await ignoreRealInput(page);
    const clock = await controlTime(page);
    await clock.playUntil({ mode: 'flying' });
    await photographFlight(page, clock, 'level');
    // Above the roofs first, so that no building interrupts the turns.
    await photographMove(page, clock, 'climb', 'KeyW', { value: 'y', atLeast: 40 });
    await photographMove(page, clock, 'right-turn', 'KeyD', { value: 'turnRate', atLeast: 1.8 });
    await photographMove(page, clock, 'left-turn', 'KeyA', { value: 'turnRate', atMost: -1.8 });
    await photographMove(page, clock, 'dive', 'KeyS', { value: 'pitch', atMost: -0.6 });
  }));

test('the bird lands on the street while S is held and takes off again', () =>
  playGame(async (page) => {
    await ignoreRealInput(page);
    const clock = await controlTime(page);
    await press(page, 'KeyS');
    await clock.playUntil({ mode: 'landing' });
    await page.screenshot({ path: test.info().outputPath('landing.png') });
    await clock.playUntil({ mode: 'walking' });
    expect((await birdState(page)).y).toBeCloseTo(0.07);
    // Still held, and the bird does not walk back.
    await clock.playUntil({ mode: 'walking', after: 0.7 });
    expect((await birdState(page)).speed).toBeGreaterThan(-0.01);
    await page.screenshot({ path: test.info().outputPath('landed.png') });
    await release(page, 'KeyS');
    await press(page, 'Space');
    await clock.playUntil({ mode: 'flying' });
  }));

test('the bird can be seen falling, standing, walking and taking off', () =>
  playGame(async (page) => {
    await ignoreRealInput(page);
    const clock = await controlTime(page);
    const picture = (name: string) => page.screenshot({ path: test.info().outputPath(`${name}.png`) });

    await steerAtTallHouse(page);
    await clock.playUntil({ mode: 'falling' });
    await page.evaluate(() => (navigator.getGamepads = () => []));
    await picture('hit');
    await clock.playUntil({ mode: 'falling', value: 'landsIn', atMost: 0.9 });
    await picture('fall');
    await clock.playUntil({ mode: 'walking' });
    await picture('landing');
    // Until the bird has come to its senses.
    await clock.playUntil({ mode: 'walking', after: 2.2 });
    await photographBird(page, 'standing');
    await photographMove(page, clock, 'turning-on-the-spot', 'KeyA', { value: 'turnRate', atMost: -2.3 });
    await press(page, 'KeyW');
    await clock.playUntil({ mode: 'walking', after: 0.7 });
    await photographBird(page, 'walking');
    await release(page, 'KeyW');
    await press(page, 'Space');
    // The hop takes 0.47 s and a picture shows at most 0.25 s of it, so one always comes in between.
    await clock.playUntil({ mode: 'takingOff', after: 0.15 });
    await photographBird(page, 'take-off');
    await clock.playUntil({ mode: 'flying' });
    await photographFlight(page, clock, 'flying-again');
  }));
