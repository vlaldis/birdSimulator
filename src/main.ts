import { onMissingDevice } from "./input/devices";
import { createMenuPad } from "./input/menu";
import { createPlayerInput } from "./input/player-input";
import {
  deleteProfile,
  findProblem,
  openSession,
  rememberNext,
  takeNext,
  type Session,
} from "./profiles/session";
import { unreadableText } from "./profiles/problems";
import type { ProfileEntry } from "./profiles/profile";
import type { MenuAction, ProfileChoice } from "./profiles/screen";
import { openProfileStore } from "./profiles/store";
import type { ChasePose } from "./render/chase-camera";
import { findGraphicsSupport } from "./render/graphics-support";
import { createHint, type Hint } from "./render/hint";
import { createHud } from "./render/hud";
import { createNameButton } from "./render/name-button";
import { createNotes, showMessage } from "./render/notice";
import { chooseProfile } from "./render/profile-screen";
import { createView, type Picture } from "./render/scene";
import type { Building } from "./sim/city";
import { CITY_DESIGN } from "./sim/city-design";
import {
  blendBird,
  isAirborne,
  surfaceBelow,
  type BirdState,
  type FlightIntent,
} from "./sim/flight";
import { BROAD_SOLIDS, FURNITURE, SOLIDS, solidsNear } from "./sim/solids";
import type { Attack, Landing, Score, StreetLife } from "./sim/street-life";
import { createWorld, predictDrop, stepWorld } from "./sim/world";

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
      getCamera: (
        player?: number,
      ) => { x: number; y: number; z: number } | null;
      buildings: readonly Building[];
      /** Name of the graphics card that draws the game, or of the software that stands in for it. */
      getGraphicsCard: () => string;
    };
  }
}

performance.mark("script");
// Building the city blocks the page for a moment, so let it show its title first.
await new Promise((resolve) =>
  requestAnimationFrame(() => setTimeout(resolve)),
);

performance.mark("raf");
const graphics = findGraphicsSupport(() => document.createElement("canvas"));
if (graphics === "none") {
  showMessage(
    document.body,
    "This browser cannot draw 3D graphics. Turn on hardware acceleration in its settings, or try another browser.",
  );
  // There is nothing to play, so the game never starts.
  await new Promise<never>(() => {});
}

performance.mark("graphics-" + graphics);
const input = createPlayerInput(window, document.body);
// Until somebody has chosen who is playing.
input.setActive(false);
const draw = createView(
  document.body,
  CITY_DESIGN,
  FURNITURE,
  SOLIDS,
  BROAD_SOLIDS,
);
performance.mark("view");
const hintBox = document.createElement("div");
document.body.append(hintBox);
const showHint = createHint(hintBox);
/** Height at the bottom of the window that the hint covers. Its lines wrap in a narrow window. */
let hintHeight = 0;
new ResizeObserver(([entry]) => {
  hintHeight = window.innerHeight - entry!.target.getBoundingClientRect().top;
}).observe(hintBox.firstElementChild!);
const showScore = createHud(document.body);

const addNote = createNotes(document.body);
const isDesktop = location.protocol === "app:";
// The desktop window has no browser settings to change, and only runs on computers.
if (!isDesktop) {
  onMissingDevice(window, () =>
    addNote("Bird Simulator needs a keyboard or a gamepad", "Continue anyway"),
  );
  if (graphics === "software") {
    addNote(
      "The game will run slowly, because this browser draws it without the graphics card. Turning on hardware acceleration in its settings may help.",
      "Close",
    );
  }
}

/** Who is playing; null until somebody is chosen. */
let session: Session | null = null;
/** While the player screen is open, the game stands still. */
let isPaused = true;
/** The player screen is open, or about to be. */
let isAsking = false;
/** The still city has to be drawn again, such as in a window of another size. */
let needsPicture = true;
window.addEventListener("resize", () => {
  needsPicture = true;
});

/** Starts the game anew with this player. Nothing of the last flight can be left over. */
function restart(name: string | undefined) {
  if (name !== undefined) rememberNext(window, name);
  location.reload();
}

/** Set while the browser cannot draw; the game stands still. Takes the message away. */
let hideLostMessage: (() => void) | null = null;
let readLostPad: () => MenuAction | null = () => null;
const canvas = document.querySelector("canvas")!;
canvas.addEventListener("webglcontextlost", () => {
  // The player needs the pointer for the button.
  document.exitPointerLock?.();
  hideLostMessage ??= showMessage(
    document.body,
    "The connection to the graphics card was lost. Press the button, Space or gamepad A to start again.",
    { label: "Reload", press: () => restart(session?.name) },
  );
  readLostPad = createMenuPad(window);
});
// Some browsers recover by themselves after a moment.
canvas.addEventListener("webglcontextrestored", () => {
  hideLostMessage?.();
  hideLostMessage = null;
  needsPicture = true;
});
// Before the player screen, which may be open under the message. Nothing may be chosen there unseen.
window.addEventListener(
  "keydown",
  (event) => {
    if (!hideLostMessage) return;
    event.stopImmediatePropagation();
    // Shortcuts and F-keys stay with the browser.
    if (
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      /^F\d/.test(event.code)
    )
      return;
    event.preventDefault();
    if (!event.repeat && ["Space", "Enter", "NumpadEnter"].includes(event.code))
      restart(session?.name);
  },
  { capture: true },
);

/** Covers the page until the first picture is drawn, then fades out by itself. */
let title = document.querySelector("#title");

const world = createWorld(SEED);
const player = world.players[0]!;
let previous = player.bird;
/** Reused every frame: the bird between the last two steps, so that motion looks even at any refresh rate. */
const drawn: BirdState = { ...player.bird };
const landing: Landing = {
  x: 0,
  y: 0,
  z: 0,
  nx: 0,
  ny: 1,
  nz: 0,
  seconds: 0,
  willHit: false,
};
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
  if (mode === "walking") return "ground";
  if (!isAirborne(mode)) return null;
  if (flightHintVisible) return "flight";
  return !hasLanded && landHintLeft > 0 ? "land" : null;
}

// Browsers draw nothing in a hidden tab. No time passes in the first frame after it either.
document.addEventListener("visibilitychange", () => {
  last = Infinity;
});

function frame(now: number) {
  if (hideLostMessage) {
    if (readLostPad() === "confirm") restart(session?.name);
    // So that no press is left for later.
    input.read(STEP);
    last = Infinity;
    requestAnimationFrame(frame);
    return;
  }
  // Not in the first frame: drawing it takes so long that the fade would be over before anybody sees it.
  if (camera) {
    title?.classList.add("leaving", ...(isAsking ? ["at-once"] : []));
    title = null;
  }
  if (isPaused) {
    last = Infinity;
    // One picture is enough for a still city, and typing a name stays quick where drawing is slow.
    if (needsPicture) drawPicture(0);
    needsPicture = false;
    requestAnimationFrame(frame);
    return;
  }
  // The first frame can carry a timestamp from just before `last` was taken.
  const frameSeconds = Math.min(Math.max(now - last, 0) / 1000, MAX_FRAME);
  pending += frameSeconds;
  last = now;
  for (; pending >= STEP; pending -= STEP) {
    previous = player.bird;
    const intent = input.read(STEP);
    stepWorld(world, [intent], STEP);
    if (previous.mode === "landing" && player.bird.mode === "walking")
      hasLanded = true;
    const { bird } = player;
    const isLow =
      bird.y - surfaceBelow(bird, solidsNear(bird.x, bird.z)) <
      LAND_HINT_HEIGHT;
    landHintLeft = isLow ? LAND_HINT_TIME : landHintLeft - STEP;
    updateFlightHint(intent);
  }
  session?.saveBest(player.score, (note) => addNote(note, "Close"));
  drawPicture(frameSeconds);
  requestAnimationFrame(frame);
}

function drawPicture(frameSeconds: number) {
  const hint = currentHint();
  showHint(hint);
  picture.covered = hint ? hintHeight : 0;
  showScore(player.score);
  picture.alpha = pending / STEP;
  blendBird(previous, player.bird, picture.alpha, drawn);
  // Only in flight, and from the bird as it is drawn, so that the marker moves as evenly as the bird.
  picture.landing =
    isAirborne(player.bird.mode) && predictDrop(drawn, world.life, landing)
      ? landing
      : null;
  picture.frameSeconds = frameSeconds;
  picture.look = input.readLook(frameSeconds);
  camera = draw(picture);
  if (performance.getEntriesByName("drawn").length < 1)
    performance.mark("drawn");
}

const store = openProfileStore(window);
const players = { store, desktop: isDesktop };

/** Opens the player screen over the game, which stands still meanwhile. */
async function askWhoPlays(problem?: string): Promise<ProfileChoice> {
  input.setActive(false);
  isPaused = true;
  isAsking = true;
  needsPicture = true;
  let entries: ProfileEntry[] = [];
  try {
    entries = await store.list();
  } catch {
    problem = unreadableText(isDesktop);
  }
  const readPad = createMenuPad(window);
  return chooseProfile(document.body, {
    entries,
    preselected: session?.key ?? entries[0]?.key ?? null,
    current: session && { key: session.key, name: session.name },
    taken: [],
    durable: store.durable,
    desktop: isDesktop,
    problem,
    // The message about lost graphics lies above the screen.
    readMenu: () => (hideLostMessage ? null : readPad()),
    onDelete: (key) => {
      const entry = entries.find((entry) => entry.key === key);
      return deleteProfile(players, {
        key,
        name: entry?.state === "ok" ? entry.profile.name : key,
      });
    },
  });
}

function play() {
  isAsking = false;
  isPaused = false;
  input.setActive(true);
}

/** Pauses the game and lets somebody else play. */
async function changePlayer() {
  if (isPaused || !session) return;
  let problem: string | undefined;
  for (;;) {
    const choice = await askWhoPlays(problem);
    if (choice.key === session.key) return play();
    // Asked before the flight is given up. The next page opens the player for good.
    const obstacle = await findProblem(players, choice);
    if (obstacle === null) return restart(choice.name);
    problem = obstacle;
  }
}

async function start() {
  let choice = takeNext(window);
  let problem: string | undefined;
  while (!session) {
    choice ??= await askWhoPlays(problem);
    const opened = await openSession(players, choice, new Date());
    if ("problem" in opened) problem = opened.problem;
    else session = opened;
    choice = null;
  }
  for (const note of session.notes) addNote(note, "Close");
  createNameButton(document.body, session.name, () => void changePlayer());
  play();
}

window.birdSimulator = {
  getState: (player = 0) => ({ ...world.players[player]!.bird }),
  getScore: (player = 0) => ({ ...world.players[player]!.score }),
  getAttack: (player = 0) => ({ ...world.players[player]!.attack }),
  getStreetLife: () => structuredClone(world.life),
  // Only the first player has a picture so far.
  getCamera: (player = 0) =>
    player === 0 && camera ? { ...camera.position } : null,
  buildings: SOLIDS,
  getGraphicsCard: () => {
    const gl = document.querySelector("canvas")!.getContext("webgl2")!;
    return String(
      gl.getParameter(
        gl.getExtension("WEBGL_debug_renderer_info")?.UNMASKED_RENDERER_WEBGL ??
          gl.RENDERER,
      ),
    );
  },
};
requestAnimationFrame(frame);
void start();
