import { expect, test, type Page } from '@playwright/test';
import { birdState, controlTime, ignoreRealInput, playGame } from './game';

/** The bird does nothing, paddles or takes off once it floats. */
type Order = 'rest' | 'paddle' | 'takeOff';

/**
 * A faked gamepad flies along the streets to the river, under the stone bridge and out on its other side. There it
 * presses X once over the water, and then holds down until the bird floats. The result notes what happened on the way.
 */
const flyAlongRiver = (page: Page) =>
  page.evaluateHandle(() => {
    const { getState, getStreetLife } = window.birdSimulator;
    const clamp = (value: number, limit: number) => Math.min(limit, Math.max(-limit, value));
    // Through the dead zone and the curve of the stick.
    const push = (value: number) => Math.sign(value) * (0.15 + 0.85 * Math.sqrt(Math.abs(value)));
    /** Each leg follows the middle of a street or of the river at a height, until the bird is past a place. */
    // On a slow computer the bird may already be past the first street to the side.
    const side = getState().z > 40 ? 30 : 0;
    const legs = [
      { yaw: 0, middle: 0, height: 9, isOver: (_x: number, z: number) => z < side + 7 },
      { yaw: -Math.PI / 2, middle: side, height: 7, isOver: (x: number) => x < -23 },
      { yaw: 0, middle: -30, height: 5, isOver: (_x: number, z: number) => z < -8 },
      { yaw: Math.PI / 2, middle: -15, height: -2.5, isOver: () => false },
    ];
    let leg = 0;
    const flight = {
      order: 'rest' as 'rest' | 'paddle' | 'takeOff',
      /** Heights of the bird between the two sides of the bridge. */
      underBridge: [] as number[],
      /** Sizes of the ripples, in the order in which they appeared. */
      ripples: [] as number[],
      splats: 0,
    };
    let lastRipple = -1;
    navigator.getGamepads = () => {
      const bird = getState();
      const { ripples, splats } = getStreetLife();
      for (const { id, size } of ripples) {
        if (id <= lastRipple) continue;
        lastRipple = id;
        flight.ripples.push(size);
      }
      flight.splats = Math.max(flight.splats, splats.length);

      let [turn, climb, button] = [0, 0, -1];
      if (bird.mode === 'flying' || bird.mode === 'landing') {
        if (legs[leg]!.isOver(bird.x, bird.z)) leg++;
        const { yaw, middle, height } = legs[leg]!;
        const aside = Math.cos(yaw) * (middle - bird.x) + Math.sin(yaw) * (middle - bird.z);
        turn = clamp(3 * (yaw + clamp(aside / 12, 0.4) - bird.yaw), 1);
        climb = clamp((height - bird.y) / 6, 0.45);
        const isOnRiver = leg === legs.length - 1;
        if (isOnRiver && Math.abs(bird.x) < 7) flight.underBridge.push(bird.y);
        if (isOnRiver && bird.x > 9) {
          if (flight.ripples.length === 0) button = 2;
          else climb = -1;
        }
        if (flight.order === 'takeOff') climb = 0.6;
      }
      if (bird.mode === 'walking' && flight.order === 'paddle') climb = 1;
      if (bird.mode === 'walking' && flight.order === 'takeOff') button = 0;
      const buttons = [0, 1, 2].map((index) => ({ pressed: index === button }));
      return [{ connected: true, axes: [push(turn), -push(climb)], buttons, mapping: 'standard' } as unknown as Gamepad];
    };
    return flight;
  });

test('the bird flies under a bridge, lands on the river, paddles and takes off again', () => {
  test.setTimeout(120_000);
  return playGame(async (page) => {
    await ignoreRealInput(page);
    const clock = await controlTime(page);
    const flight = await flyAlongRiver(page);
    const give = (order: Order) => flight.evaluate((flight, order) => void (flight.order = order), order);

    // The embankments are 3.5 m high, so that only a bird on the water stands this low.
    await clock.playUntil({ mode: 'walking', value: 'y', atMost: -3 });
    await clock.playUntil({ after: 0.5 });
    await page.screenshot({ path: test.info().outputPath('floating.png') });
    const resting = await birdState(page);
    expect(resting.mode).toBe('walking');
    expect(resting.y).toBeCloseTo(-3.43, 6);
    expect(Math.abs(resting.speed)).toBeLessThan(0.05);

    const { underBridge, ripples, splats } = await flight.jsonValue();
    // The underside of the bridge is 0.5 m below the street.
    expect(underBridge.length).toBeGreaterThan(0);
    expect(Math.max(...underBridge)).toBeLessThan(-0.5);
    // A small one of the drop, which leaves nothing else, and a big one of the bird.
    expect(ripples).toEqual([0.3, 1]);
    expect(splats).toBe(0);
    expect(await page.evaluate(() => window.birdSimulator.getScore().hits)).toBe(0);

    await give('paddle');
    await clock.playUntil({ after: 1 });
    const paddling = await birdState(page);
    expect(paddling.y).toBeCloseTo(-3.43, 6);
    // Slower than it walks on a street, where it does 1 m/s.
    expect(paddling.speed).toBeGreaterThan(0.3);
    expect(paddling.speed).toBeLessThan(0.5);
    expect(paddling.x - resting.x).toBeGreaterThan(0.2);

    await give('takeOff');
    await clock.playUntil({ mode: 'flying', value: 'y', atLeast: 0 });
  });
});
