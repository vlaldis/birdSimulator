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

### Controls

| Device | In the air | On the ground |
| --- | --- | --- |
| Keyboard | `A`/`D` turn, `W`/`S` climb and descend, hold `S` near the ground to land, `E` poops | `A`/`D` turn, `W`/`S` walk forward and back, `E` poops, `Space` takes off |
| Mouse | Right and left turn, up and down climb and descend, keep moving down near the ground to land | Right and left turn, up and down walk forward and back |
| Gamepad | Left stick; up climbs, hold it down near the ground to land; `X` (the left face button) or the right trigger poops | Left stick walks and turns, `X` or the right trigger poops, `A` (the bottom face button) takes off |

In flight, a ring on the ground shows where a poop released now would land. It turns bright yellow when it would hit somebody; a drop that would land close to a person is drawn to them. The number in the top left corner counts the people you have hit, and how many in a row. Somebody who is still dirty does not count again until they are clean.

To look at the bird from any side, hold the right mouse button and drag, or use the right stick of the gamepad. It does not change where the bird flies. The view returns behind the bird 1.5 s after you stop; while the bird stands on the ground, it stays.

Click in the game to steer with the mouse; `Esc` releases the pointer. All devices work at the same time.

Let go in flight and the bird levels out by itself. Diving gains speed and climbing loses it. Holding down close to the street or a flat roof lands the bird; letting go before it stands flies on, and steering down only a little skims along 1 m above the surface. A bird that flies into a building falls to the street or the roof below and walks there until you take off again.

## Develop

The game is developed by AI agents. In Claude Code, run `/deliver <what you want>` and the change goes from issue to merged pull request. `/deliver` alone takes the oldest open issue.

For a run without prompts, use Claude Code's auto mode. In the default mode it asks before editing files in the task worktree and before some git commands, because `.claude/settings.json` pre-approves only part of the workflow.

- [AGENTS.md](AGENTS.md): rules, commands and workflow
- [docs/vision.md](docs/vision.md): what the game is
- [docs/architecture.md](docs/architecture.md): how the code is organised
