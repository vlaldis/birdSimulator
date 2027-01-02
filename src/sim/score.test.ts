import { describe, expect, it } from 'vitest';
import { createPeople } from './people';
import { countHit, countMiss, createScore } from './score';
import { createWalkGraph } from './streets';

const graph = createWalkGraph([{ x: 0, z: 0, width: 16, depth: 16, height: 10 }]);
const [clean] = createPeople(graph, 1, { seed: 1 });
const person = (id: number, dirtyFor = 0) => ({ ...clean!, id, dirtyFor });

describe('score', () => {
  it('counts people and hits in a row', () => {
    const score = createScore();
    countHit(score, person(4));
    countHit(score, person(0));
    expect(score).toEqual({ hits: 2, streak: 2, bestStreak: 2, pecks: 0, lastHitPerson: 0, lastHitAge: 0 });
  });

  it('ends the streak on a miss but keeps the hits and the best streak', () => {
    const score = createScore();
    countHit(score, person(1));
    countHit(score, person(2));
    countMiss(score);
    expect(score).toMatchObject({ hits: 2, streak: 0, bestStreak: 2 });
    countHit(score, person(3));
    expect(score).toMatchObject({ hits: 3, streak: 1, bestStreak: 2 });
  });

  it('ignores a dirty person completely, until the last moment', () => {
    const score = createScore();
    countHit(score, person(1));
    score.lastHitAge = 5;
    const before = { ...score };
    countHit(score, person(2, 0.001));
    expect(score).toEqual(before);
  });
});
