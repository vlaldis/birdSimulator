import type { Person, Score } from './street-life';

export const createScore = (): Score => ({ hits: 0, streak: 0, bestStreak: 0, lastHitPerson: -1, lastHitAge: 0 });

/** Call it before the person gets dirty: one who is dirty already neither counts nor ends the streak. */
export function countHit(score: Score, person: Person): void {
  if (person.dirtyFor > 0) return;
  score.hits++;
  score.streak++;
  score.bestStreak = Math.max(score.bestStreak, score.streak);
  score.lastHitPerson = person.id;
  score.lastHitAge = 0;
}

export function countMiss(score: Score): void {
  score.streak = 0;
}
