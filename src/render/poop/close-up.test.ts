import { describe, expect, it } from 'vitest';
import { createAttack, PECK_DURATION, PECK_SAFE_TIME } from '../../sim/attack';
import { createScore } from '../../sim/score';
import type { Person } from '../../sim/street-life';
import { createCloseUp, SHOW_TIME } from './close-up';

const STEP = 1 / 60;

/** Three people and one player, whose clocks run as in the simulation. */
function createGame() {
  const people = [0, 1, 2].map((id) => ({ id, peckSafeFor: 0 }) as Person);
  const score = createScore();
  const attack = createAttack();
  const find = createCloseUp();
  const look = () => {
    const { kind, person, age, shot } = find(people, score, attack);
    return { kind, person: person?.id, age, shot };
  };
  return {
    look,
    /** By this player, unless it is another one who shares only the people. */
    peck(id: number, isOwn = true) {
      people[id]!.peckSafeFor = PECK_SAFE_TIME;
      if (isOwn) Object.assign(attack, { phase: 'peck', age: 0, target: id });
    },
    hit(id: number) {
      score.hits++;
      score.lastHitPerson = id;
      score.lastHitAge = 0;
    },
    /** Returns what was shown, one entry for each change. */
    wait(seconds: number) {
      const shown: string[] = [];
      for (let time = 0; time < seconds; time += STEP) {
        score.lastHitAge += STEP;
        attack.age += STEP;
        if (attack.phase === 'peck' && attack.age >= PECK_DURATION) Object.assign(attack, { phase: 'idle', age: 0, target: -1 });
        for (const person of people) person.peckSafeFor = Math.max(0, person.peckSafeFor - STEP);
        const { kind, person } = look();
        const entry = kind ? `${kind} ${person}` : 'nobody';
        if (shown.at(-1) !== entry) shown.push(entry);
      }
      return shown;
    },
  };
}

describe('close-up', () => {
  it('shows nobody before the first hit or peck, nor for a beak that reaches nobody', () => {
    const game = createGame();
    expect(game.wait(1)).toEqual(['nobody']);
    const attack = { ...createAttack(), phase: 'peck' as const };
    expect(createCloseUp()([], createScore(), attack).kind).toBeNull();
  });

  it('shows a pecked person for a moment', () => {
    const game = createGame();
    game.peck(1);
    expect(game.look()).toMatchObject({ kind: 'peck', person: 1, age: 0 });
    expect(game.wait(SHOW_TIME - 0.1)).toEqual(['peck 1']);
    expect(game.wait(1)).toEqual(['peck 1', 'nobody']);
  });

  it('shows only the pecks of this player', () => {
    const game = createGame();
    game.peck(1, false);
    expect(game.wait(3)).toEqual(['nobody']);
  });

  it.each([1, 2])('replaces a peck of person 1 at once when a drop hits person %i', (id) => {
    const game = createGame();
    game.peck(1);
    game.wait(0.5);
    const { shot } = game.look();
    game.hit(id);
    expect(game.look()).toMatchObject({ kind: 'splat', person: id, age: 0, shot: shot + 1 });
    // The peck does not come back.
    expect(game.wait(4)).toEqual([`splat ${id}`, 'nobody']);
  });

  it('does not interrupt a hit for a peck, nor show the peck later', () => {
    const game = createGame();
    game.hit(0);
    game.wait(SHOW_TIME - 0.1);
    const { shot } = game.look();
    // The hit ends while the beak still snaps.
    game.peck(1);
    expect(game.look()).toMatchObject({ kind: 'splat', person: 0, shot });
    expect(game.wait(3)).toEqual(['splat 0', 'nobody']);
    game.peck(2);
    expect(game.look().kind).toBe('peck');
  });

  it('prefers the hit when both happen in the same step', () => {
    const game = createGame();
    game.peck(1);
    game.hit(1);
    expect(game.wait(3)).toEqual(['splat 1', 'nobody']);
  });

  it('counts everybody who is shown once, also the same person again', () => {
    const game = createGame();
    const before = game.look().shot;
    game.peck(1);
    game.wait(1);
    expect(game.look().shot).toBe(before + 1);
    game.peck(2);
    game.wait(1);
    expect(game.look().shot).toBe(before + 2);
    game.hit(0);
    game.wait(1);
    game.hit(0);
    game.wait(3);
    expect(game.look().shot).toBe(before + 4);
    game.wait(PECK_SAFE_TIME);
    game.peck(2);
    game.wait(1);
    expect(game.look().shot).toBe(before + 5);
  });
});
