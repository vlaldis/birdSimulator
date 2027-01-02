# Bird Simulator

An offline desktop game: fly over a city as a bird, complete missions and poop on as many people as you can.

## Play

Requires Node.js 24.

```
npm ci
npx install-electron
npm start
```

The game also runs in a current Chrome, Edge or Firefox: `npm run build`, then `npx vite preview` and open the address that it prints. The folder `dist/` works under any web address, but not when `index.html` is opened as a file. Once loaded, the game makes no network requests.

The game asks who is playing. A name is enough; there is no password. It keeps the best result of each player in the browser or, in the desktop window, on the computer. Click your name in the top right corner to pause, switch or delete players.

### Controls

| Device | In the air | On the ground |
| --- | --- | --- |
| Keyboard | `A`/`D` turn, `W`/`S` climb and descend, hold `S` near the ground to land, `E` poops, `F` pecks | `A`/`D` turn, `W`/`S` walk forward and back, `E` poops, `F` pecks, `Space` takes off |
| Mouse | Right and left turn, up and down climb and descend, keep moving down near the ground to land, left button pecks | Right and left turn, up and down walk forward and back, left button pecks |
| Gamepad | Left stick; up climbs, hold it down near the ground to land; `X` (the left face button) or the right trigger poops, `B` (the right face button) or the right bumper pecks | Left stick walks and turns, `X` or the right trigger poops, `B` or the right bumper pecks, `A` (the bottom face button) takes off |

In flight, a ring on the ground shows where a poop released now would land. It turns bright yellow when it would hit somebody; a drop that would land close to a person is drawn to them. The first number in the top left corner counts the people you have hit, and how many in a row. Somebody who is still dirty does not count again until they are clean.

A marker over somebody means that the beak can reach them. In flight the bird then swoops at their head by itself, pecks and gives the control back; on the ground it pecks at once. A pecked person is startled and stands still for 3 s, which makes them easy to poop on. The second number in the top left corner counts your pecks, apart from the hits.

To look at the bird from any side, hold the right mouse button and drag, or use the right stick of the gamepad. It does not change where the bird flies. The view returns behind the bird 1.5 s after you stop; while the bird stands on the ground, it stays.

Click in the game to steer and peck with the mouse; `Esc` releases the pointer. All devices work at the same time.

Let go in flight and the bird levels out by itself. Diving gains speed and climbing loses it. Holding down close to the street, a flat roof or the river lands the bird; letting go before it stands flies on, and steering down only a little skims along 1 m above the surface. A bird that flies into a building, a tree trunk or a lamp falls to the street or the roof below and walks there until you take off again. On the river it floats and paddles with the same controls. You can fly under all the bridges; a poop in the water hits nobody.

## Develop

The game is developed by AI agents. In Claude Code, run `/deliver <what you want>` and the change goes from issue to merged pull request. `/deliver` alone takes the oldest open issue.

For a run without prompts, use Claude Code's auto mode. In the default mode it asks before editing files in the task worktree and before some git commands, because `.claude/settings.json` pre-approves only part of the workflow.

- [AGENTS.md](AGENTS.md): rules, commands and workflow
- [docs/vision.md](docs/vision.md): what the game is
- [docs/architecture.md](docs/architecture.md): how the code is organised
