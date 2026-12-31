import { createPlayerInput } from './input/player-input';
import { createHint } from './render/hint';
import { createView } from './render/scene';
import { stepBird } from './sim/bird';
import { CITY, type Building } from './sim/city';
import { blendBird, START, type BirdState, type FlightIntent } from './sim/flight';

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
const showHint = createHint(document.body);

let previous: BirdState = START;
let bird: BirdState = START;
/** Reused every frame: the state between the last two steps, so that motion looks even at any refresh rate. */
const drawn: BirdState = { ...START };
let last = performance.now();
let pending = 0;

let hintVisible = true;
let wasSteering = false;
let wasCaptured = false;

/** Hides the hint when the player starts steering or captures the mouse; releasing the mouse brings it back. */
function updateHint({ turn, climb }: FlightIntent) {
  const steering = turn !== 0 || climb !== 0;
  const captured = input.mouseCaptured;
  if (wasCaptured && !captured) hintVisible = true;
  // Only the start of steering counts, so that a key held during the release does not hide the hint at once.
  else if (captured || (steering && !wasSteering)) hintVisible = false;
  wasSteering = steering;
  wasCaptured = captured;
}

function frame(now: number) {
  // The first frame can carry a timestamp from just before `last` was taken.
  const frameSeconds = Math.min(Math.max(now - last, 0) / 1000, MAX_FRAME);
  pending += frameSeconds;
  last = now;
  for (; pending >= STEP; pending -= STEP) {
    previous = bird;
    const intent = input.read(STEP);
    bird = stepBird(bird, intent, STEP, CITY);
    updateHint(intent);
  }
  showHint(hintVisible);
  draw(blendBird(previous, bird, pending / STEP, drawn), frameSeconds);
  requestAnimationFrame(frame);
}

window.birdSimulator = { getState: () => ({ ...bird }), buildings: CITY };
requestAnimationFrame(frame);
