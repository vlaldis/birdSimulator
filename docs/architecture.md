# Architecture

TypeScript, Three.js, Vite. Electron runs the built game as a desktop window.

| Path | Responsibility | May depend on |
| --- | --- | --- |
| `src/sim/` | Game rules and state: flight, people, food, predators, missions, scoring | nothing outside `src/sim/` |
| `src/render/` | Three.js scene, camera, models, effects | `src/sim/` types |
| `src/input/` | Devices to one `PlayerIntent` and one `LookIntent` | `src/sim/` types |
| `src/main.ts` | Fixed-step loop that connects the parts | everything |
| `electron/` | Desktop window; serves `dist/` through `app://` | Node, Electron |
| `tests/e2e/` | Playwright tests of the real Electron app | the built game |
| `tests/preview/` | Contact sheets for judging the look of the birds, the city and its people. `npx electron tools/preview.mjs <bird\|city\|people>` writes one to `test-results/preview/`; `city` also fails when the worst view is over budget | `src/` |
| `tools/` | Development scripts | Node |

## Rules

- **Pure simulation.** `src/sim/` has no Three.js, DOM, clock or `Math.random()`. Time comes in as `dt`, randomness as a seeded source. ESLint enforces this.
- **Fixed step.** The simulation advances in steps of 1/60 s whatever the frame rate.
- **Units.** Metres, seconds, radians. Y is up; yaw 0 faces -Z.
- **Bird modes.** `stepBird` picks the rules by `BirdState.mode`: `flying` (`flight.ts`), `landing` (`landing.ts`), then `falling`, `walking` and `takingOff` (`ground.ts`). Holding down close to the street or a roof starts a landing, which ends in walking, or in flight when the player calls it off. A hit in flight or while landing starts a fall, the fall ends in walking, and only the take-off press leads from the ground back to flight. While landing, `pitch` and `speed` still describe the path; `pose.ts` raises the body. `y` is the centre of the body in every mode.
- **Attack.** `attack.ts` has the rules of the beak. In each step `startAttack` handles the press, `steerAttack` replaces the intent of a swooping bird before `stepBird` and helps it back along the street afterwards (`Attack.returnYaw`), and `stepAttack` pecks and chooses the next target once birds and people have moved. So the marker, which is `Attack.target` while idle, shows whom a press in the next step attacks. Before it marks somebody, `wouldReach` flies the whole swoop and the way back ahead of time with `stepBird`, among the solids nearby. So a change of the flight or of the swoop needs no new limits for the marker. A swoop obeys the rules of flight and collision, with one exception: `BirdIntent.swoops` lets the bird turn tighter and its nose follow faster, and turns off levelling out early and landing, without which the bird would not get down to a head.
- **World.** `world.ts` holds the whole game state as plain JSON data and `stepWorld` advances it. `players` holds everything that belongs to one player (bird, score, drop cooldown, attack), `life` what all of them share (people, drops, splats). Players are told apart by their index, which drops (`owner`) and people (`provokedBy`) refer to; the game has one so far. Birds are replaced in every step, everything else changes in place so that a step allocates as little as possible. Random numbers come only from `life.random`, so the same seed and inputs give the same game.
- **Streets.** `streets.ts` has the sizes of pavements and zebras, which the renderer draws, and the graph that people walk on. Build the graph from `CITY`, not from `SOLIDS`. Nobody gets more than 1.2 m from it, which keeps people out of walls and off the road.
- **People** exist all over the city all the time. What sets them apart (`look`) never affects the rules.
- **Drops** follow an exact parabola: `poop.ts` computes what they reach, so no speed passes through a wall, and `predictLanding` always agrees with the real drop. The aim assist (`assist`) only changes the velocity at the release, and both use it. Both expect people to walk straight on, and startled ones to stop and walk on later (`averageSpeed`).
- **Presses.** `takeOff`, `drop` and `attack` are true for one step per press. The devices turn a held button into one press; the simulation only decides whether it counts.
- **Looking around** belongs to the view, not to the simulation: `readLook` is called once per drawn frame, `look-around.ts` turns it into angles and the chase camera applies them. The bird's path never depends on it.
- **Solids.** Buildings are boxes that may overlap or stand inside each other, such as a chimney that runs down through its house. `collision.ts` alone decides whether a box supports the bird or blocks it.
- **City.** `city.ts` lays out the houses, `city-design.ts` derives their floors, doors and roof units. Its `SOLIDS` is everything the bird and the camera collide with. Colours and parts live in `src/render/city/`.
- **Geometry and collision agree.** Anything solid is data in `src/sim/`, and the renderer draws that data. Parts may recess into a solid but stick out at most 0.06 m, because the camera keeps 0.1 m from walls; anything larger needs its own solid. What the bird can stand on has a flat top at the height of its solid. Only foliage, cloth and things thinner than 0.1 m can be flown through.
- **Ground** is flush at y = 0. Draw kerbs by colour. Separate layers in one plane with `polygonOffset` and `renderOrder`; small height offsets flicker in the distance.
- **Data over code.** Species, missions and districts are typed data tables that the rules read.
- **Offline.** No CDN, remote fonts, telemetry or network calls. Electron blocks network requests. Assets are bundled.
- **Assets.** Prefer procedural geometry and sound. A downloaded asset needs a licence that allows redistribution (CC0 preferred) and an entry in `docs/assets.md`.
- **Performance.** Target 60 fps at 1080p on an integrated GPU: at most 200 draw calls and 500,000 triangles per frame, including shadows, people, effects and the splat cam; `tools/preview.mjs city` measures the worst view and reports when it is over budget; one shadow map, no post-processing, pixel ratio at most 1.5. Use `InstancedMesh` for anything repeated, and do not allocate in the frame loop.
- **Graphics card.** Of two cards the game takes the stronger one: `electron/main.cjs` asks Chromium for it, and `powerPreference` in `scene.ts` asks the browser. `window.birdSimulator.getGraphicsCard()` names the one in use; end-to-end tests draw in software (SwiftShader).
- **Shadows.** The shadow map is too coarse for small things to shade themselves. Give birds and objects up to half a metre `addSmallShadows` from `environment.ts`.
- **Test window.** End-to-end tests draw in software, so `playGame` shrinks the window to 640 x 360; everything else is the real game. Use `resizeWindow` for a picture in full size.
- **Test access.** `window.birdSimulator` exposes game state read-only to end-to-end tests: `getState()` returns a copy of the bird, including its mode, `getScore()` of the score, `getAttack()` of the attack, `getCamera()` the place of the camera (null before the first picture), `getStreetLife()` a copy of the people, drops and splats, and `buildings` lists the boxes it collides with. The first four take the index of a player, by default the first.
- **Fake devices.** Tests replace browser APIs from `page.evaluate`, not game code. For a gamepad, replace `navigator.getGamepads`; the game calls it afresh on every step and once more per frame for the view, so let the answer depend on the state of the game and not on the number of calls. Every pad needs `connected`, `axes` and `buttons`, and `mapping: 'standard'` for the right stick, the right trigger and the right bumper. For the mouse, stub `requestPointerLock`, `exitPointerLock` and `document.pointerLockElement` (`document.body` while captured), dispatch `pointerlockchange` on `document`, then `mousemove` with `movementX` and `movementY` on `window`; `mousedown` with `button: 0` on `document.body` pecks. To look around, dispatch `mousedown` with `button: 2` on `document.body`, moves with `buttons: 2`, and `mouseup` with `button: 2`. `ignoreRealInput` keeps the real mouse and keyboard out of such tests.
