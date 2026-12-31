import { createKeyboard } from './input/keyboard';
import { createView } from './render/scene';
import { stepFlight, type BirdState } from './sim/flight';

const STEP = 1 / 60;
const MAX_FRAME = 0.25;

declare global {
  interface Window {
    /** Read-only view of the game state for end-to-end tests. */
    birdSimulator: { getState: () => BirdState };
  }
}

const readIntent = createKeyboard(window);
const draw = createView(document.body);

let bird: BirdState = { x: 0, y: 20, z: 60, yaw: 0 };
let last = performance.now();
let pending = 0;

function frame(now: number) {
  pending += Math.min((now - last) / 1000, MAX_FRAME);
  last = now;
  for (; pending >= STEP; pending -= STEP) bird = stepFlight(bird, readIntent(), STEP);
  draw(bird);
  requestAnimationFrame(frame);
}

window.birdSimulator = { getState: () => ({ ...bird }) };
requestAnimationFrame(frame);
