# Architecture

TypeScript, Three.js, Vite. Electron runs the built game as a desktop window.

| Path | Responsibility | May depend on |
| --- | --- | --- |
| `src/sim/` | Game rules and state: flight, people, food, predators, missions, scoring | nothing outside `src/sim/` |
| `src/render/` | Three.js scene, camera, models, effects | `src/sim/` types |
| `src/input/` | Devices to one `PlayerIntent` | `src/sim/` types |
| `src/main.ts` | Fixed-step loop that connects the parts | everything |
| `electron/` | Desktop window; serves `dist/` through `app://` | Node, Electron |
| `tests/e2e/` | Playwright tests of the real Electron app | the built game |
| `tests/preview/` | Contact sheet of a model in many poses, for judging its look. `npx electron tools/preview-bird.mjs` writes it to `test-results/preview/` | `src/render/` |
| `tools/` | Development scripts | Node |

## Rules

- **Pure simulation.** `src/sim/` has no Three.js, DOM, clock or `Math.random()`. Time comes in as `dt`, randomness as a seeded source. ESLint enforces this.
- **Fixed step.** The simulation advances in steps of 1/60 s whatever the frame rate.
- **Units.** Metres, seconds, radians. Y is up; yaw 0 faces -Z.
- **Bird modes.** `stepBird` picks the rules by `BirdState.mode`: `flying` (`flight.ts`), then `falling`, `walking` and `takingOff` (`ground.ts`). A contact in flight starts a fall, the fall ends in walking, and only the take-off press leads back to flight. `y` is the centre of the body in every mode.
- **Solids.** Buildings are boxes that may overlap or stand inside each other, such as a chimney that runs down through its house. `collision.ts` alone decides whether a box supports the bird or blocks it.
- **Data over code.** Species, missions and districts are typed data tables that the rules read.
- **Offline.** No CDN, remote fonts, telemetry or network calls. Electron blocks network requests. Assets are bundled.
- **Assets.** Prefer procedural geometry and sound. A downloaded asset needs a licence that allows redistribution (CC0 preferred) and an entry in `docs/assets.md`.
- **Performance.** Target 60 fps on an integrated GPU. Use `InstancedMesh` for anything repeated, and do not allocate in the frame loop.
- **Test access.** `window.birdSimulator` exposes game state read-only to end-to-end tests: `getState()` returns a copy of the bird, including its mode, and `buildings` lists the boxes it collides with.
- **Fake devices.** Tests replace browser APIs from `page.evaluate`, not game code. For a gamepad, replace `navigator.getGamepads`; the game calls it afresh on every step, and every pad needs `connected`, `axes` and `buttons`. For the mouse, stub `requestPointerLock`, `exitPointerLock` and `document.pointerLockElement` (`document.body` while captured), dispatch `pointerlockchange` on `document`, then `mousemove` with `movementX` and `movementY` on `window`.
