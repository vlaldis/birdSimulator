import { createKeyboard } from './input/keyboard';
import { createView } from './render/scene';
import { CITY } from './sim/city';
import { START, stepFlight, type BirdState } from './sim/flight';

const STEP = 1 / 60;
const MAX_FRAME = 0.25;

declare global {
  interface Window {
    /** Read-only view of the game state for end-to-end tests. */
    birdSimulator: { getState: () => BirdState };
  }
}

const readIntent = createKeyboard(window);
const draw = createView(document.body, CITY);

let bird: BirdState = START;
let last = performance.now();
let pending = 0;

function frame(now: number) {
  // The first frame can carry a timestamp from just before `last` was taken.
  const frameSeconds = Math.min(Math.max(now - last, 0) / 1000, MAX_FRAME);
  pending += frameSeconds;
  last = now;
  for (; pending >= STEP; pending -= STEP) bird = stepFlight(bird, readIntent(), STEP);
  draw(bird, frameSeconds);
  requestAnimationFrame(frame);
}

window.birdSimulator = { getState: () => ({ ...bird }) };
requestAnimationFrame(frame);
