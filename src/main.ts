import { createPlayerInput } from './input/player-input';
import { createView } from './render/scene';
import { CITY, type Building } from './sim/city';
import { blendBird, START, stepFlight, type BirdState } from './sim/flight';

const STEP = 1 / 60;
const MAX_FRAME = 0.25;

declare global {
  interface Window {
    /** Read-only view of the game state for end-to-end tests. */
    birdSimulator: { getState: () => BirdState; buildings: readonly Building[] };
  }
}

const input = createPlayerInput(window, document.body);
const draw = createView(document.body, CITY);

let previous: BirdState = START;
let bird: BirdState = START;
/** Reused every frame: the state between the last two steps, so that motion looks even at any refresh rate. */
const drawn: BirdState = { ...START };
let last = performance.now();
let pending = 0;

function frame(now: number) {
  // The first frame can carry a timestamp from just before `last` was taken.
  const frameSeconds = Math.min(Math.max(now - last, 0) / 1000, MAX_FRAME);
  pending += frameSeconds;
  last = now;
  for (; pending >= STEP; pending -= STEP) {
    previous = bird;
    bird = stepFlight(bird, input.read(STEP), STEP, CITY);
  }
  draw(blendBird(previous, bird, pending / STEP, drawn), frameSeconds);
  requestAnimationFrame(frame);
}

window.birdSimulator = { getState: () => ({ ...bird }), buildings: CITY };
requestAnimationFrame(frame);
