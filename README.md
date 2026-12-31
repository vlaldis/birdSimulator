# Bird Simulator

An offline desktop game: fly over a city as a bird, complete missions and poop on as many people as you can.

## Play

Requires Node.js 24.

```
npm ci
npx install-electron
npm start
```

### Controls

| Device | Steering |
| --- | --- |
| Keyboard | `A`/`D` turn, `W`/`S` climb and descend |
| Mouse | Click in the game to capture the pointer, then move right or left to turn and up or down to climb and descend. `Esc` releases the pointer |
| Gamepad | Left stick; up climbs |

All devices work at the same time. Let go and the bird levels out by itself. Diving gains speed and climbing loses it.

## Develop

The game is developed by AI agents. In Claude Code, run `/deliver <what you want>` and the change goes from issue to merged pull request. `/deliver` alone takes the oldest open issue.

For a run without prompts, use Claude Code's auto mode. In the default mode it asks before editing files in the task worktree and before some git commands, because `.claude/settings.json` pre-approves only part of the workflow.

- [AGENTS.md](AGENTS.md): rules, commands and workflow
- [docs/vision.md](docs/vision.md): what the game is
- [docs/architecture.md](docs/architecture.md): how the code is organised
