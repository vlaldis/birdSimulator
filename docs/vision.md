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
- When the bird collides with a building, it falls to the ground. The fall is quick and funny, with a somersault.
- On the ground the bird walks until the player presses the take-off button.
- Controls: keyboard and mouse, or a gamepad.
- The left mouse button is an attack on a person and an attack on food. The attack uses the beak; pooping has its own control.
- The player can look at the bird from all sides: with the secondary stick on a gamepad, and with the usual mouse control on a PC.
- The game runs as an offline desktop game and as a web version in a browser.
- The web version opens after logging in. A name is enough.
- There is no database at first: a player's data is stored in the browser under their name.
- Players can be switched on one device.
- Two players can play on one computer with a split screen.
- A river runs through the city. Along it there are water works, lakes, waterfalls, bridges and similar sights.
- The look is colourful, stylised low-poly. Models and animations are generated in code. See "Look and animation".
- The first bird is the nanday conure.

The web version, the split screen and the river are planned and not built yet.

## Look and animation

Approved by the owner.

- **Buildings** are assembled by a generator from parts: ground floor with shops, storeys with windows, roof with chimneys, antennas or air conditioning. Each district has its own rules and colours: pitched roofs in the old town, glass towers in the business centre, slab blocks in the housing estate. Repeated parts are instanced.
- **City life** comes from small animations: windows lighting up, flags, laundry on lines, smoke, cars.
- **Birds** share one jointed model: body, head, two-part wings, tail and legs. Species differ in proportions and colours, so a new species is mostly new data.
- **Birds are at real scale.** The nanday is 30 cm long with a 40 cm wingspan.
- **Bird animation** follows the flight: clumsy bounces in level flight (only drawn, they do not change the steering), frantic flapping when climbing, gliding when descending, banking in turns, steering with the tail. Eating, impact and pooping have their own animations.
- **Atmosphere** comes from shadows, warm light, distance haze and simple effects such as feathers.
- If birds made in code do not look good enough, model them in Blender through scripts. Use ready-made CC0 models only for small props.

## Working assumptions

Chosen by agents, not by the owner. Change them when the owner says otherwise.

- What is built by now, newer than the last sentence of "Requirements": the web version, not published on the internet yet, and the river without its lakes, waterfalls and water works. The split screen is not built yet.
- One player, later also two on a split screen; third-person camera, 3D, comic and non-gory tone.
- Eating restores energy and refills the ammunition for pooping, which ties food to the main goal.
- Until there is food, pooping needs no ammunition. At most one drop every 0.4 s.
- Pooping is `E`, or `X` or the right trigger on a gamepad. It works in flight, while landing and while walking, not during a fall or a take-off.
- A hit is forgiving: within 0.7 m of a person, after a fall of at least 1 m. One drop hits one person.
- A gentle aim assist bends a drop that would land up to 2.5 m from a clean person so that it hits them, by at most 2 m/s and never through a wall. Without it the moment to press would be shorter than a player's reaction.
- The score is the number of people hit, and apart from it the number of people pecked. A person counts as hit again once clean, after 45 s; hitting a dirty one changes nothing. A miss ends the series of hits in a row, unless the drop fell less than 1 m, such as onto the roof that the bird walks on.
- A ring shows in flight where a drop would land. It fades out below 1.5 m, where it would fill the picture around a landing bird, and during a swoop. After a hit, a small picture shows the victim, whom the bird has already passed.
- The peck is a separate action: the left mouse button once the mouse is captured, `F`, or `B` or the right bumper on a gamepad. It works in flight, while landing and while walking, not during a fall or a take-off. At most one every 0.6 s.
- A marker shows whom a peck would reach now. In flight that is somebody up to 20 m ahead whom the bird would reach from its speed, height and direction, and then fly on without hitting a wall, even if the player does nothing. They are marked early enough to react, and stay marked as long as the bird can reach them, so that the marker does not jump between people; on the ground somebody within 0.9 m ahead. Without a marker the beak only snaps, and the path does not change.
- In flight the bird swoops at the marked head by itself, for at most 1.5 s, and turns tighter than usual. Then it turns back along the street by itself, because people walk close to walls, for at most 2 s. Against a turn by the player that help fades, and it is gone from half of the full turn on; in the same direction the stronger of the two counts. It comes back when they let go, towards a clear heading near where they have turned to. A building in the way still causes a fall.
- A peck at a marked person calls off a landing. Down that is still held after a swoop does not land the bird, until it has been released or the bird has flown more than 3 m above the surface.
- While that help lasts the bird also turns past trunks and lamps by itself, even against the player's turn, by as little as possible. At any other time it hits them.
- A pecked person is startled, not hurt: they jump, hold their head, look around and stand still for 3 s. Each such peck counts as one in its own number, also of the same person later. It adds nothing to the hits and neither extends nor ends their series; it makes the person easier to poop on. Nobody can be pecked while they react, nor again within 10 s. A small picture shows their fright, unless it is showing a hit.
- The same attack will take food.
- People are adults of varied looks, which never affect the rules. They walk on pavements, cross on zebras and walk around the bird; they neither block nor hurt it. A victim jumps, shakes a fist and hurries on.
- About one person in twelve sits on a bench and faces the road, an easy target that stands still. After a hit or a peck they jump up, react in front of the bench and sit down again in the same place. They stay dirty as long as anybody else.
- Trees, lamps, benches and bins stand along the kerb. Hitting a trunk, a lamp, a bench or a bin is like hitting a building. Foliage can be flown through, and drops fall through it and past trunks and lamps, so that people under a tree can be hit. The bird can land on a bench or a bin, but not yet on lamps or branches. Trunks, lamps and foliage never move the camera; they dissolve where they would hide the bird.
- Take-off is `Space` or the bottom face button (A) on a gamepad. Only a new press on the ground counts, so it cannot rescue a fall.
- Flying into a building from the side causes a fall, also a light one and also during a landing, except that a bird that is landing may brush along a wall. So does hitting a roof hard from above. Close to the ground, also late in a landing, it is only a stumble without a somersault. Falling costs no progress.
- Holding down within 3 m of the street or a roof lands the bird on its feet, in about a second. Letting go or climbing before that flies on. After a take-off, down lands the bird again only once it has been released or the bird has flown more than 3 m above what is below it, such as past the edge of the roof. Steering down less than half way only skims 1 m above the surface.
- The river comes out of a tunnel in the north-west, flows through the city to the harbour in the east and ends in a bay. Its water lies 3.5 m below the street, between stone embankments. Seven bridges carry streets and their walkers over it, and the bird can fly under each of them.
- Holding down within 3 m of the water lands the bird there as on a street. It floats, paddles at 0.4 m/s, slower than it walks, and takes off like from the ground. A bird that falls into the water, or walks off the edge of an embankment, floats as well and is not hurt.
- A drop on water leaves a ripple and no stain, and counts as a miss like one on the street.
- Planned for the river and not built yet: a lake, a waterfall, a dam, a lock, boats, and water fun such as skimming and bathing.
- Looking around is the right stick on a gamepad, or dragging with the right mouse button. It never changes the flight, and steering stays relative to the bird. The view returns behind the bird by itself 1.5 s after the last input, but not while the bird stands. The camera keeps its distance and does not go below the bird.
- Predators are cats, hawks and dogs; traps are nets, cages and glue boards. Being caught ends the current flight, not the overall progress.
- Species differ in speed, agility, energy use and capacity. Conures: nanday first, then green-cheeked and sun.
- Districts: old town, park, harbour, housing estate, business centre.
- Progress is saved locally.
- The desktop version uses the same player choice and the same kind of storage as the web version.
- A name is not protection: anyone using the same browser or computer can open or delete any player. The game says so.
- So far only the best result and the last time of playing are stored with a player. Names and results never leave the device.
- The web version is for computers with a keyboard or a gamepad. There is no touch control. It is the same game as the desktop version.

## Suggested order

1. Flight that feels good, with mouse and gamepad controls and collisions with buildings.
2. Pedestrians, pooping, hits and score.
3. Food and energy.
4. Predators and traps.
5. Missions, unlocking species, saved progress.
6. Districts and discovery.
7. Sound, menus and settings.
8. Packaged Windows installer.
