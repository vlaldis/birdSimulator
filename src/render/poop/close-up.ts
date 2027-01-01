import { PECK_SAFE_TIME } from '../../sim/attack';
import type { Attack, Person, Score } from '../../sim/street-life';

/** Seconds that a person is shown. */
export const SHOW_TIME = 2;

/** Whom the small picture shows. */
export interface CloseUp {
  /** `splat` scored, `peck` did not; null shows nobody. */
  readonly kind: 'splat' | 'peck' | null;
  readonly person: Person | undefined;
  /** Seconds since the hit or the peck. */
  readonly age: number;
  /** Goes up with everybody who is shown, also when it is the same person again. */
  readonly shot: number;
}

const findPerson = (people: readonly Person[], id: number): Person | undefined =>
  // Ids are positions in the list unless somebody reorders it.
  people[id]?.id === id ? people[id] : people.find((other) => other.id === id);

/**
 * Chooses between the last person whom this player hit and the last one whom this player pecked. A hit comes first: it
 * replaces a peck at once, and a peck while a hit is shown is never shown, not even later.
 */
export function createCloseUp(): (people: readonly Person[], score: Readonly<Score>, attack: Readonly<Attack>) => CloseUp {
  const closeUp = { kind: null as CloseUp['kind'], person: undefined as Person | undefined, age: 0, shot: 0 };
  let hits = 0;
  /** Target of the running peck, so that each one counts once. */
  let target = -1;
  /** Id of the person whose fright is shown, or -1. */
  let pecked = -1;

  const show = (kind: CloseUp['kind'], person: Person | undefined, age: number) => {
    if (kind && (kind !== closeUp.kind || person !== closeUp.person)) closeUp.shot++;
    closeUp.kind = kind;
    closeUp.person = person;
    closeUp.age = age;
    return closeUp;
  };

  return (people, score, attack) => {
    const lastTarget = target;
    target = attack.phase === 'peck' ? attack.target : -1;
    if (target >= 0 && target !== lastTarget) pecked = target;

    const victim = score.lastHitPerson >= 0 && score.lastHitAge < SHOW_TIME ? findPerson(people, score.lastHitPerson) : undefined;
    if (victim) {
      pecked = -1;
      if (hits !== score.hits && closeUp.kind === 'splat' && victim === closeUp.person) closeUp.shot++;
      hits = score.hits;
      return show('splat', victim, score.lastHitAge);
    }
    const startled = pecked >= 0 ? findPerson(people, pecked) : undefined;
    const age = startled ? PECK_SAFE_TIME - startled.peckSafeFor : SHOW_TIME;
    if (age < SHOW_TIME) return show('peck', startled, age);
    pecked = -1;
    return show(null, undefined, 0);
  };
}
