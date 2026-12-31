# Game vision

The source of truth for what the game should be. Agents decide open details in the spirit of this document. Only the owner changes the "Requirements" section.

## Requirements

- The player is a bird flying over a city.
- The goal is to poop on as many people as possible.
- The player completes missions. Completed missions unlock new bird species.
- Species include parrots, and conures are mandatory.
- The city has several districts, discovered gradually by flying.
- The player must collect food and eat.
- The player avoids predators and traps set by people.
- When the bird collides with a building, it falls to the ground.
- On the ground the bird walks until the player presses the take-off button.
- Controls: keyboard and mouse, or a gamepad.
- The game runs on a local computer, offline. There is no online version.

## Working assumptions

Chosen by agents, not by the owner. Change them when the owner says otherwise.

- Single player, third-person camera, 3D, stylised low-poly look, comic and non-gory tone.
- Eating restores energy and refills the ammunition for pooping, which ties food to the main goal.
- Take-off is `Space` or the bottom face button (A) on a gamepad. A bird that falls onto a roof walks there. Falling costs no progress.
- Predators are cats, hawks and dogs; traps are nets, cages and glue boards. Being caught ends the current flight, not the overall progress.
- Species differ in speed, agility, energy use and capacity. Conures: green-cheeked, sun and nanday.
- Districts: old town, park, harbour, housing estate, business centre.
- Progress is saved locally.

## Suggested order

1. Flight that feels good, with mouse and gamepad controls and collisions with buildings.
2. Pedestrians, pooping, hits and score.
3. Food and energy.
4. Predators and traps.
5. Missions, unlocking species, saved progress.
6. Districts and discovery.
7. Sound, menus and settings.
8. Packaged Windows installer.
