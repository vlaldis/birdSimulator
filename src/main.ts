import { onMissingDevice } from './input/devices';
import { createPlayerInput } from './input/player-input';
import type { ChasePose } from './render/chase-camera';
import { findGraphicsSupport } from './render/graphics-support';
import { createHint, type Hint } from './render/hint';
import { createHud } from './render/hud';
import { createNotes, showMessage } from './render/notice';
import { createView, type Picture } from './render/scene';
import type { Building } from './sim/city';
import { CITY_DESIGN } from './sim/city-design';
import { blendBird, isAirborne, surfaceBelow, type BirdState, type FlightIntent } from './sim/flight';
import { BROAD_SOLIDS, FURNITURE, SOLIDS, solidsNear } from './sim/solids';
import type { Attack, Landing, Score, StreetLife } from './sim/street-life';
import { createWorld, predictDrop, stepWorld } from './sim/world';

const STEP = 1 / 60;
const MAX_FRAME = 0.25;
/** The same people in the same places at every start. */
const SEED = 1;

declare global {
  interface Window {
    /** Read-only view of the game state for end-to-end tests. `player` is an index, by default the first one. */
    birdSimulator: {
      getState: (player?: number) => BirdState;
      getScore: (player?: number) => Score;
      getAttack: (player?: number) => Attack;
      getStreetLife: () => StreetLife;
      /** Null before the first picture. */
      getCamera: (player?: number) => { x: number; y: number; z: number } | null;
      buildings: readonly Building[];
      /** Name of the graphics card that draws the game, or of the software that stands in for it. */
      getGraphicsCard: () => string;
    };
  }
}

// Building the city blocks the page for a moment, so let it show its title first.
await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));

const graphics = findGraphicsSupport(() => document.createElement('canvas'));
if (graphics === 'none') {
  showMessage(
    document.body,
    'This browser cannot draw 3D graphics. Turn on hardware acceleration in its settings, or try another browser.',
  );
  // There is nothing to play, so the game never starts.
  await new Promise<never>(() => {});
}

const input = createPlayerInput(window, document.body);
const draw = createView(document.body, CITY_DESIGN, FURNITURE, SOLIDS, BROAD_SOLIDS);
const hintBox = document.createElement('div');
document.body.append(hintBox);
const showHint = createHint(hintBox);
/** Height at the bottom of the window that the hint covers. Its lines wrap in a narrow window. */
let hintHeight = 0;
new ResizeObserver(([entry]) => {
  hintHeight = window.innerHeight - entry!.target.getBoundingClientRect().top;
}).observe(hintBox.firstElementChild!);
const showScore = createHud(document.body);

// The desktop window has no browser settings to change, and only runs on computers.
if (location.protocol !== 'app:') {
  const addNote = createNotes(document.body);
  onMissingDevice(window, () => addNote('Bird Simulator needs a keyboard or a gamepad', 'Continue anyway'));
  if (graphics === 'software') {
    addNote(
      'The game will run slowly, because this browser draws it without the graphics card. Turning on hardware acceleration in its settings may help.',
      'Close',
    );
  }
}

/** Set while the browser cannot draw; the game stands still. Takes the message away. */
let hideLostMessage: (() => void) | null = null;
const canvas = document.querySelector('canvas')!;
canvas.addEventListener('webglcontextlost', () => {
  // The player needs the pointer for the button.
  document.exitPointerLock?.();
  hideLostMessage ??= showMessage(
    document.body,
    'The connection to the graphics card was lost. Press the button, Space or gamepad A to start again.',
    { label: 'Reload', press: () => location.reload() },
  );
});
// Some browsers recover by themselves after a moment.
canvas.addEventListener('webglcontextrestored', () => {
  hideLostMessage?.();
  hideLostMessage = null;
});

/** Covers the page until the first picture is drawn, then fades out by itself. */
let title = document.querySelector('#title');

const world = createWorld(SEED);
const player = world.players[0]!;
let previous = player.bird;
/** Reused every frame: the bird between the last two steps, so that motion looks even at any refresh rate. */
const drawn: BirdState = { ...player.bird };
const landing: Landing = { x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, seconds: 0, willHit: false };
const picture: Picture = {
  bird: drawn,
  score: player.score,
  attack: player.attack,
  life: world.life,
  landing: null,
  alpha: 0,
  frameSeconds: 0,
  look: { yaw: 0, pitch: 0, active: false },
  covered: 0,
};
let camera: ChasePose | null = null;
let last = performance.now();
let pending = 0;

let flightHintVisible = true;
/** Until the first landing, the way to land is shown again when the bird flies this low above the street or a roof. */
const LAND_HINT_HEIGHT = 6;
/** Seconds that it stays, so that it does not blink while roofs and streets pass below. */
const LAND_HINT_TIME = 2;
let landHintLeft = 0;
let hasLanded = false;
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
  const { mode } = player.bird;
  if (mode === 'walking') return 'ground';
  if (!isAirborne(mode)) return null;
  if (flightHintVisible) return 'flight';
  return !hasLanded && landHintLeft > 0 ? 'land' : null;
}

// Browsers draw nothing in a hidden tab. No time passes in the first frame after it either.
document.addEventListener('visibilitychange', () => {
  last = Infinity;
});

function frame(now: number) {
  if (hideLostMessage) {
    if (input.read(STEP).takeOff) location.reload();
    last = Infinity;
    requestAnimationFrame(frame);
    return;
  }
  // Not in the first frame: drawing it takes so long that the fade would be over before anybody sees it.
  if (camera) {
    title?.classList.add('leaving');
    title = null;
  }
  // The first frame can carry a timestamp from just before `last` was taken.
  const frameSeconds = Math.min(Math.max(now - last, 0) / 1000, MAX_FRAME);
  pending += frameSeconds;
  last = now;
  for (; pending >= STEP; pending -= STEP) {
    previous = player.bird;
    const intent = input.read(STEP);
    stepWorld(world, [intent], STEP);
    if (previous.mode === 'landing' && player.bird.mode === 'walking') hasLanded = true;
    const { bird } = player;
    const isLow = bird.y - surfaceBelow(bird, solidsNear(bird.x, bird.z)) < LAND_HINT_HEIGHT;
    landHintLeft = isLow ? LAND_HINT_TIME : landHintLeft - STEP;
    updateFlightHint(intent);
  }
  const hint = currentHint();
  showHint(hint);
  picture.covered = hint ? hintHeight : 0;
  showScore(player.score);
  picture.alpha = pending / STEP;
  blendBird(previous, player.bird, picture.alpha, drawn);
  // Only in flight, and from the bird as it is drawn, so that the marker moves as evenly as the bird.
  picture.landing = isAirborne(player.bird.mode) && predictDrop(drawn, world.life, landing) ? landing : null;
  picture.frameSeconds = frameSeconds;
  picture.look = input.readLook(frameSeconds);
  camera = draw(picture);
  requestAnimationFrame(frame);
}

window.birdSimulator = {
  getState: (player = 0) => ({ ...world.players[player]!.bird }),
  getScore: (player = 0) => ({ ...world.players[player]!.score }),
  getAttack: (player = 0) => ({ ...world.players[player]!.attack }),
  getStreetLife: () => structuredClone(world.life),
  // Only the first player has a picture so far.
  getCamera: (player = 0) => (player === 0 && camera ? { ...camera.position } : null),
  buildings: SOLIDS,
  getGraphicsCard: () => {
    const gl = document.querySelector('canvas')!.getContext('webgl2')!;
    return String(gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER));
  },
};
requestAnimationFrame(frame);
