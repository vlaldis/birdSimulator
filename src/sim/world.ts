import { stepBird } from './bird';
import { CITY } from './city';
import { SOLIDS } from './city-design';
import { START, type BirdState, type PlayerIntent } from './flight';
import { createPeople, stepPeople } from './people';
import { predictLanding, releaseDrop, stepPoop } from './poop';
import { createScore } from './score';
import type { Landing, StreetLife } from './street-life';
import { createWalkGraph } from './streets';

/** Everything that changes during the game, as plain JSON data. */
export interface World {
  /** Replaced, never changed in place, so the one from before a step can be kept for blending. */
  bird: BirdState;
  /** Changed in place. */
  life: StreetLife;
}

/** Two to four people along a typical street. */
const POPULATION = 1200;

/** Around the buildings only; a chimney has no pavement. */
const WALK_GRAPH = createWalkGraph(CITY);

/** People all over the city, before the first drop. The same seed always gives the same people. */
export function createStreetLife(seed: number): StreetLife {
  const random = { seed };
  return {
    random,
    people: createPeople(WALK_GRAPH, POPULATION, random),
    drops: [],
    splats: [],
    score: createScore(),
    cooldown: 0,
    nextId: 0,
  };
}

export const createWorld = (seed: number): World => ({ bird: { ...START }, life: createStreetLife(seed) });

/** Advances the whole game by one step. */
export function stepWorld(world: World, intent: PlayerIntent, dt: number): void {
  const { life } = world;
  // Before the bird moves, so that the drop goes exactly where the player last saw the prediction.
  if (intent.drop) releaseDrop(life, world.bird, SOLIDS);
  world.bird = stepBird(world.bird, intent, dt, SOLIDS);
  stepPeople(life, WALK_GRAPH, world.bird, dt);
  stepPoop(life, SOLIDS, dt);
}

/** `predictLanding` for a drop released in the next step. */
export const predictDrop = ({ bird, life }: World, out: Landing): boolean => predictLanding(bird, life.people, SOLIDS, out);
