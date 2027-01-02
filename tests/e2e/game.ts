import { mkdtemp, rm } from "node:fs/promises";
import { execSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  _electron as electron,
  expect,
  type ElectronApplication,
  type Page,
} from "@playwright/test";
import type { BirdMode, BirdState } from "../../src/sim/flight";

/**
 * Size of the window during tests. Software rendering needs about 0.5 s for a full-size picture of the city, and the
 * game slows down below 4 frames per second. Only the size differs: the tests draw everything that players see.
 */
const SMALL_WINDOW = [640, 360] as const;
/** The size in which the desktop game opens. */
export const FULL_WINDOW = [1280, 720] as const;

/** Resizes the window and waits until the game draws in the new size. */
export async function resizeWindow(
  app: ElectronApplication,
  page: Page,
  size: readonly [number, number],
): Promise<void> {
  const drawn = async () => {
    // A minimised or maximised window ignores a new size, and whoever uses the computer can do that at any moment.
    await app.evaluate(({ BrowserWindow }, [width, height]) => {
      const window = BrowserWindow.getAllWindows()[0]!;
      if (window.isMinimized()) window.restore();
      if (window.isMaximized()) window.unmaximize();
      const [nowWidth, nowHeight] = window.getContentSize();
      if (nowWidth !== width || nowHeight !== height)
        window.setContentSize(width, height);
    }, size);
    return page.evaluate(() => ({
      window: window.innerWidth,
      canvas: document.querySelector("canvas")?.width,
    }));
  };
  await expect
    .poll(drawn, { timeout: 30_000 })
    .toEqual({ window: size[0], canvas: size[0] });
}

/** Chromium lets only the focused window capture the mouse, and other programs may have taken the focus meanwhile. */
export async function focusWindow(app: ElectronApplication): Promise<void> {
  const isFocused = () =>
    app.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0]!;
      if (!window.isFocused()) window.focus();
      return window.isFocused();
    });
  await expect.poll(isFocused, "the test window gets the focus").toBe(true);
}

/** A moment of the game, described by the bird. Everything that is given has to be true at the same time. */
export interface Moment {
  mode?: BirdMode;
  value?: "y" | "yaw" | "pitch" | "turnRate" | "landsIn";
  atLeast?: number;
  atMost?: number;
  /** Seconds of game time since the game went on. */
  after?: number;
}

interface GameClock {
  /** Lets the game go on and stops it again in the first picture of this moment. */
  playUntil(moment: Moment): Promise<void>;
  /** Lets the game go on without stopping it. */
  play(): void;
}

/**
 * Lets a test stop the game at a moment, for example to take a picture of a fall. A busy computer needs longer for the
 * picture than the fall takes. Time stands still for the game while it is stopped. Do not call `page.waitForFunction`
 * meanwhile, because it waits for the next frame of the page.
 */
export async function controlTime(page: Page) {
  const clock = await page.evaluateHandle((): GameClock => {
    // The game itself never lets more time than this pass in a picture, in seconds.
    const MAX_FRAME = 0.25;
    const STEP = 1 / 60;
    const nextFrame = window.requestAnimationFrame.bind(window);
    let stopped = false;
    let waiting: FrameRequestCallback[] = [];
    let wanted: { moment: Moment; reached: () => void } | null = null;
    /** Real time of the last picture, and how much of the real time the game has missed, in milliseconds. */
    let last: number | null = null;
    let missed = 0;
    let resuming = false;
    let played = 0;

    const isNow = ({
      mode,
      value,
      atLeast = -Infinity,
      atMost = Infinity,
      after = 0,
    }: Moment) => {
      const bird: BirdState = window.birdSimulator.getState();
      const number = value ? bird[value] : 0;
      return (
        (!mode || bird.mode === mode) &&
        number >= atLeast &&
        number <= atMost &&
        played >= after
      );
    };
    const draw = (callback: FrameRequestCallback) => (now: number) => {
      if (stopped) {
        waiting.push(callback);
        return;
      }
      // The pause counts as a single step of the game.
      if (resuming && last !== null) missed += now - last - STEP * 1000;
      const passed = last === null ? 0 : resuming ? STEP : (now - last) / 1000;
      resuming = false;
      played += Math.min(passed, MAX_FRAME);
      last = now;
      callback(now - missed);
      if (!wanted || !isNow(wanted.moment)) return;
      stopped = true;
      wanted.reached();
      wanted = null;
    };
    window.requestAnimationFrame = (callback) => nextFrame(draw(callback));

    const play = () => {
      played = 0;
      if (!stopped) return;
      stopped = false;
      resuming = true;
      const callbacks = waiting;
      waiting = [];
      for (const callback of callbacks) window.requestAnimationFrame(callback);
    };
    return {
      play,
      playUntil: (moment) =>
        new Promise((reached) => {
          wanted = { moment, reached };
          play();
        }),
    };
  });
  return {
    async playUntil(moment: Moment): Promise<void> {
      let timer: NodeJS.Timeout | undefined;
      const tooLong = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new Error(
                `The game did not get to ${JSON.stringify(moment)} in 30 s`,
              ),
            ),
          30_000,
        );
      });
      try {
        await Promise.race([
          clock.evaluate((clock, moment) => clock.playUntil(moment), moment),
          tooLong,
        ]);
      } finally {
        clearTimeout(timer);
      }
    },
    play: () => clock.evaluate((clock) => clock.play()),
  };
}

/** The player of the tests that are not about players. */
const TESTER = "Tester";

/** The screen that asks who is playing. */
export const profileScreen = (page: Page) => page.getByTestId("profile-screen");

/** Types a name on the player screen and starts to play. */
export async function playAs(page: Page, name: string): Promise<void> {
  const screen = profileScreen(page);
  const newPlayer = screen.getByRole("button", { name: "New player" });
  await expect(screen).toBeVisible({ timeout: 20_000 });
  if (await newPlayer.isVisible()) await newPlayer.click();
  await screen.getByLabel("Your name").fill(name);
  await screen.locator("button[type=submit]").click();
  await expect(page.getByTestId("player-name")).toHaveText(name);
}

/** Runs something with an empty folder for what the game stores, and deletes the folder afterwards. */
export async function withEmptyData(
  run: (folder: string) => Promise<void>,
): Promise<void> {
  const folder = await mkdtemp(join(tmpdir(), "bird-simulator-test-"));
  try {
    await run(folder);
  } finally {
    // Windows holds on to the files for a moment after the game has closed.
    await rm(folder, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 200,
    });
  }
}

type Play = (page: Page, app: ElectronApplication) => Promise<void>;

/** Starts the desktop game as a new player, runs the test in its window and fails on any error in the page. */
export const playGame = (play: Play): Promise<void> =>
  withEmptyData((folder) =>
    openGame(folder, async (page, app) => {
      await playAs(page, TESTER);
      await play(page, app);
    }),
  );

/** Starts the desktop game with the players stored in this folder, up to the player screen. */
export async function openGame(dataFolder: string, play: Play): Promise<void> {
  // Software rendering: CI machines have no GPU. Without choosing it for ANGLE, the GPU process there crashes at the
  // start and takes the WebGL context of the game with it.
  const args = [
    ".",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--force-device-scale-factor=1",
  ];
  args.push(`--user-data-dir=${dataFolder}`);
  if (process.platform === "linux") args.push("--no-sandbox");
  const started = Date.now();
  const procs = () => {
    try {
      return execSync(
        "ps -eo pid,ppid,etimes,rss,pcpu,stat,args --sort=-pcpu | grep -i electron | grep -v grep | cut -c1-110 | head -12; uptime; free -m | head -2",
      ).toString();
    } catch {
      return "n/a";
    }
  };
  const before = process.platform === "linux" ? procs() : "n/a";
  const app = await electron.launch({ args });
  const launched = Date.now() - started;
  const out: string[] = [];
  app
    .process()
    .stderr?.on("data", (d) => out.push(`${Date.now() - started}: ${d}`));
  try {
    // Never the players of whoever uses the computer.
    expect(await app.evaluate(({ app }) => app.getPath("userData"))).toBe(
      dataFolder,
    );
    const page = await app.firstWindow();
    const windowAt = Date.now() - started;
    page.on("console", (m) =>
      out.push(`${Date.now() - started}: console ${m.text()}`),
    );
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const marks = () =>
      page.evaluate(() =>
        JSON.stringify({
          t: Math.round(performance.now()),
          m: performance
            .getEntriesByType("mark")
            .map((m) => `${m.name}:${Math.round(m.startTime)}`),
          nav: performance
            .getEntriesByType("navigation")
            .map((n) =>
              Math.round((n as PerformanceNavigationTiming).domInteractive),
            ),
          rs: document.readyState,
          vis: document.visibilityState,
          url: location.href,
          text: document.body?.innerText.slice(0, 200),
        }),
      );
    try {
      await page.waitForFunction(
        () => window.birdSimulator !== undefined,
        undefined,
        { timeout: 20_000 },
      );
    } catch (error) {
      console.log(
        `\nPROBE NOSTART ${Date.now() - started} launched ${launched} window ${windowAt} has ${await page.evaluate(() => window.birdSimulator !== undefined)} ${await marks()}\n${out.join("").slice(0, 4000)}\nBEFORE ${before}\nNOW ${procs()}`,
      );
      for (let i = 0; i < 4; i++) {
        const raf = await page.evaluate(() =>
          Promise.race([
            new Promise((r) => requestAnimationFrame(() => r("raf"))),
            new Promise((r) => setTimeout(() => r("no raf"), 2000)),
          ]),
        );
        console.log(
          `PROBE LATER ${Date.now() - started} ${String(raf)} ${await marks()}`,
        );
      }
      throw error;
    }
    const readyAt = Date.now() - started;
    await requireWebGL(page);
    // Skips the fade of the title: it would be in the screenshots, and waiting for it would let the bird fly on.
    await page.addStyleTag({ content: "#title.leaving { display: none; }" });
    await expect(page.locator("#title")).toBeHidden({ timeout: 15_000 });
    await resizeWindow(app, page, SMALL_WINDOW);
    console.log(
      `\nPROBE START launched ${launched} window ${windowAt} ready ${readyAt} small ${Date.now() - started} ${await marks()} | ${before
        .split("\n")
        .filter((l) => /electron|load|Mem/.test(l))
        .join(" / ")
        .slice(0, 700)}`,
    );
    await play(page, app);
    await requireWebGL(page);
    expect(errors).toEqual([]);
  } finally {
    const closing = Date.now();
    await app.close();
    console.log(
      `PROBE CLOSE ${Date.now() - closing} whole ${Date.now() - started}`,
    );
  }
}

/** Without a WebGL context the simulation runs on but nothing is drawn. A loss is reported even if it is restored. */
function requireWebGL(page: Page): Promise<void> {
  return page.evaluate(() => {
    const onLost = () => {
      throw new Error("The WebGL context was lost");
    };
    window.addEventListener("webglcontextlost", onLost, {
      capture: true,
      once: true,
    });
    if (
      document
        .querySelector("canvas")
        ?.getContext("webgl2")
        ?.isContextLost() !== false
    )
      onLost();
  });
}

const KEYBOARD_EVENTS = ["keydown", "keyup", "blur"];
const MOUSE_EVENTS = [
  "mousemove",
  "mousedown",
  "mouseup",
  "click",
  "contextmenu",
];

/** For tests that fake a device: whoever uses the computer meanwhile cannot steer the bird or drop anything. */
export function ignoreRealInput(
  page: Page,
  { exceptMouse = false } = {},
): Promise<void> {
  return page.evaluate(
    (types) => {
      for (const type of types) {
        window.addEventListener(
          type,
          (event) => event.isTrusted && event.stopImmediatePropagation(),
          { capture: true },
        );
      }
      navigator.getGamepads = () => [];
    },
    exceptMouse ? KEYBOARD_EVENTS : [...KEYBOARD_EVENTS, ...MOUSE_EVENTS],
  );
}

/** Real pointer lock needs a focused window, which a CI machine cannot promise. */
export const fakePointerLock = (page: Page) =>
  page.evaluate(() => {
    let locked: Element | null = null;
    const lock = (element: Element | null) => {
      if (locked === element) return;
      locked = element;
      document.dispatchEvent(new Event("pointerlockchange"));
    };
    Object.defineProperty(document, "pointerLockElement", {
      get: () => locked,
    });
    document.exitPointerLock = () => lock(null);
    document.body.requestPointerLock = () =>
      Promise.resolve(lock(document.body));
  });

export const birdState = (page: Page) =>
  page.evaluate(() => window.birdSimulator.getState());

/** The line with the controls at the bottom of the screen. */
export const hint = (page: Page) => page.getByTestId("hint");

/** Above every building, where steering cannot end in a hit. */
export async function climbAboveRoofs(page: Page): Promise<void> {
  const send = (type: string) =>
    page.evaluate(
      (type) => window.dispatchEvent(new KeyboardEvent(type, { code: "KeyW" })),
      type,
    );
  await send("keydown");
  await expect
    .poll(async () => (await birdState(page)).y, { timeout: 15_000 })
    .toBeGreaterThan(35);
  await send("keyup");
  await expect
    .poll(async () => (await birdState(page)).pitch)
    .toBeLessThan(0.01);
}
