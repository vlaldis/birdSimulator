import { createPlayerInput } from './input/player-input';
import type { ChasePose } from './render/chase-camera';
import { createHint, type Hint } from './render/hint';
import { createView } from './render/scene';
import { stepBird } from './sim/bird';
import type { Building } from './sim/city';
import { CITY_DESIGN, SOLIDS } from './sim/city-design';
import { blendBird, START, type BirdState, type FlightIntent } from './sim/flight';

const STEP = 1 / 60;
const MAX_FRAME = 0.25;

declare global {
  interface Window {
    /** Read-only view of the game state for end-to-end tests. */
    birdSimulator: {
      getState: () => BirdState;
      /** Null before the first picture. */
      getCamera: () => { x: number; y: number; z: number } | null;
      buildings: readonly Building[];
    };
  }
}

// Building the city blocks the page for a moment, so let it show its title first.
await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));

const input = createPlayerInput(window, document.body);
const draw = createView(document.body, CITY_DESIGN, SOLIDS);
const showHint = createHint(document.body);

/** Covers the page until the first picture is drawn. */
let title = document.querySelector('#title');

let previous: BirdState = START;
let bird: BirdState = START;
/** Reused every frame: the state between the last two steps, so that motion looks even at any refresh rate. */
const drawn: BirdState = { ...START };
let camera: ChasePose | null = null;
let last = performance.now();
let pending = 0;

let flightHintVisible = true;
let wasSteering = false;
let wasCaptured = false;

/** Hides the flight hint when the player starts steering or captures the mouse; releasing the mouse brings it back. */
function updateFlightHint({ turn, climb }: FlightIntent) {
  const steering = turn !== 0 || climb !== 0;
  const captured = input.mouseCaptured;
  if (wasCaptured && !captured) flightHintVisible = true;
  // Only the start of steering counts, so that a key held during the release does not hide the hint at once.
  else if (captured || (steering && !wasSteering)) flightHintVisible = false;
  wasSteering = steering;
  wasCaptured = captured;
}

/** On the ground always the way back into the air; nothing while the player has no control. */
function currentHint(): Hint | null {
  if (bird.mode === 'walking') return 'ground';
  return bird.mode === 'flying' && flightHintVisible ? 'flight' : null;
}

function frame(now: number) {
  // The first frame can carry a timestamp from just before `last` was taken.
  const frameSeconds = Math.min(Math.max(now - last, 0) / 1000, MAX_FRAME);
  pending += frameSeconds;
  last = now;
  for (; pending >= STEP; pending -= STEP) {
    previous = bird;
    const intent = input.read(STEP);
    bird = stepBird(bird, intent, STEP, SOLIDS);
    updateFlightHint(intent);
  }
  showHint(currentHint());
  camera = draw(blendBird(previous, bird, pending / STEP, drawn), frameSeconds, input.readLook(frameSeconds));
  title?.remove();
  title = null;
  requestAnimationFrame(frame);
}

window.birdSimulator = {
  getState: () => ({ ...bird }),
  getCamera: () => camera && { ...camera.position },
  buildings: SOLIDS,
};
requestAnimationFrame(frame);
