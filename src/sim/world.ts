import { createAttack, startAttack, steerAttack, stepAttack } from './attack';
import { stepBird } from './bird';
import { CITY } from './city';
import { START, type BirdState, type PlayerIntent } from './flight';
import { createPeople, stepPeople } from './people';
import { predictLanding, releaseDrop, stepPoop } from './poop';
import { rippleUnderBird, stepRipples } from './ripples';
import { RIVER } from './river';
import { createScore } from './score';
import { ATTACK_SOLIDS, BROAD_SOLIDS, SEATS, solidsNear } from './solids';
import type { Landing, Player, StreetLife } from './street-life';
import { createWalkGraph } from './streets';

/** Everything that changes during the game, as plain JSON data. */
export interface World {
  /** One, or more who share the same city. Their index tells them apart. */
  players: Player[];
  /** Changed in place. */
  life: StreetLife;
}

/** Two to four people along a typical street. */
const POPULATION = 1200;
/** How many of them sit on benches. */
const SITTERS = 100;

/** Around the buildings and along the river; a chimney has no pavement. */
const WALK_GRAPH = createWalkGraph(CITY, RIVER.cells);

/** People all over the city, before the first drop. The same seed always gives the same people. */
export function createStreetLife(seed: number): StreetLife {
  const random = { seed };
  return {
    random,
    people: createPeople(WALK_GRAPH, POPULATION, random, SEATS, SITTERS),
    drops: [],
    splats: [],
    ripples: [],
    nextId: 0,
  };
}

export const createPlayer = (): Player => ({
  bird: { ...START },
  score: createScore(),
  cooldown: 0,
  attack: createAttack(),
});

/** A game with one player. */
export const createWorld = (seed: number): World => ({ players: [createPlayer()], life: createStreetLife(seed) });

/** Advances the whole game by one step. Takes one intent for each player. */
export function stepWorld({ players, life }: World, intents: readonly PlayerIntent[], dt: number): void {
  stepRipples(life, dt);
  // Before the birds move, so that a drop goes exactly where the player last saw the prediction.
  for (let i = 0; i < players.length; i++) {
    if (intents[i]!.drop) releaseDrop(life, players, i, BROAD_SOLIDS);
  }
  for (let i = 0; i < players.length; i++) {
    if (intents[i]!.attack) startAttack(life, players, i);
  }
  for (let i = 0; i < players.length; i++) {
    const player = players[i]!;
    const { bird } = player;
    const near = solidsNear(bird.x, bird.z);
    player.bird = stepBird(bird, steerAttack(life, player, intents[i]!, ATTACK_SOLIDS, dt), dt, near);
    rippleUnderBird(life, bird, player.bird, near);
  }
  stepPeople(life, WALK_GRAPH, players, dt);
  for (let i = 0; i < players.length; i++) stepAttack(life, players, i, ATTACK_SOLIDS, dt);
  stepPoop(life, players, BROAD_SOLIDS, dt);
}

/** `predictLanding` for a drop that this bird releases in the next step. */
export const predictDrop = (bird: BirdState, { people }: StreetLife, out: Landing): boolean =>
  predictLanding(bird, people, BROAD_SOLIDS, out);
