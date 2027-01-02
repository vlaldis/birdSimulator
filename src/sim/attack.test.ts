import { describe, expect, it } from 'vitest';
import {
  ATTACK_COOLDOWN,
  createAttack,
  HELP_TIME,
  mapForAttack,
  PECK_DURATION,
  PECK_SAFE_TIME,
  startAttack,
  steerAttack,
  stepAttack,
  SWOOP_RANGE,
  SWOOP_TIME,
  WALK_REACH,
} from './attack';
import { stepBird } from './bird';
import { CHANNEL, EAST, FLOATING, SHORE } from './channel.fixture';
import type { Building } from './city';
import { STAND_HEIGHT, START, type BirdIntent, type BirdState } from './flight';
import { SEAT_BEHIND } from './people';
import { createScore } from './score';
import type { Person, Player, StreetLife } from './street-life';

const STEP = 1 / 60;
const NOTHING: BirdIntent = { turn: 0, climb: 0, takeOff: false };
const DOWN: BirdIntent = { ...NOTHING, climb: -1 };
const WALKING: Partial<BirdState> = { mode: 'walking', y: STAND_HEIGHT, speed: 0 };

interface Game {
  life: StreetLife;
  players: Player[];
  solids: Building[];
}

const personAt = (id: number, x: number, z: number, changes: Partial<Person> = {}): Person => ({
  id,
  x,
  z,
  yaw: 0,
  previousX: x,
  previousZ: z,
  previousYaw: 0,
  speed: 0,
  walkSpeed: 1.4,
  from: 0,
  to: 1,
  side: 0,
  seat: -1,
  height: 1.7,
  look: 0,
  stride: 0,
  reaction: 'none',
  reactionAge: 0,
  dirtyFor: 0,
  peckSafeFor: 0,
  provokedBy: -1,
  ...changes,
});

const playerWith = (bird: Partial<BirdState>): Player => ({
  bird: { ...START, x: 0, y: 4, z: 0, ...bird },
  score: createScore(),
  cooldown: 0,
  attack: createAttack(),
});

/** Birds fly towards -Z from the origin. Everybody stands still, and the targets are already marked. */
function game(people: Person[], birds: Partial<BirdState>[] = [{}], solids: Building[] = []): Game {
  const life = { random: { seed: 1 }, people, drops: [], splats: [], ripples: [], nextId: 0 };
  const result = { life, players: birds.map(playerWith), solids };
  mark(result);
  return result;
}

function mark({ life, players, solids }: Game): void {
  for (let i = 0; i < players.length; i++) stepAttack(life, players, i, mapForAttack(solids), 0);
}

function step({ life, players, solids }: Game, intent = NOTHING): void {
  const map = mapForAttack(solids);
  for (const player of players) player.bird = stepBird(player.bird, steerAttack(life, player, intent, map, STEP), STEP, solids);
  for (let i = 0; i < players.length; i++) stepAttack(life, players, i, map, STEP);
}

/** Steps until no bird swoops, and returns the seconds that took. */
function finishSwoops(current: Game, intent = NOTHING): number {
  let steps = 0;
  for (; current.players.some(({ attack }) => attack.phase === 'swoop') && steps < 200; steps++) step(current, intent);
  return steps * STEP;
}

const press = ({ life, players }: Game, owner = 0) => startAttack(life, players, owner);
const targetOf = (people: Person[], bird: Partial<BirdState> = {}, solids: Building[] = []) =>
  game(people, [bird], solids).players[0]!.attack.target;

describe('the target in flight', () => {
  it('is nobody in an empty street', () => expect(targetOf([])).toBe(-1));

  it('is somebody ahead within the range', () => {
    const level = { y: 1.8 };
    expect(targetOf([personAt(0, 0, -SWOOP_RANGE + 0.1)], level)).toBe(0);
    expect(targetOf([personAt(0, 0, -SWOOP_RANGE - 0.1)], level)).toBe(-1);
    expect(targetOf([personAt(0, 0, 5)], level)).toBe(-1);
  });

  it('is not somebody too far to the side, or too steeply below', () => {
    expect(targetOf([personAt(0, 4, -11)])).toBe(0);
    expect(targetOf([personAt(0, 12, -7)])).toBe(-1);
    expect(targetOf([personAt(0, 0, -15)], { y: 9 })).toBe(0);
    expect(targetOf([personAt(0, 0, -4)], { y: 9 })).toBe(-1);
  });

  it('is closer to a bird that has braked to land', () => {
    const people = [personAt(0, 0, -13)];
    expect(targetOf(people, { mode: 'landing', y: 2, speed: 13 })).toBe(0);
    expect(targetOf(people, { mode: 'landing', y: 2, speed: 4 })).toBe(-1);
  });

  it('can still be attacked a moment after the mark appears', () => {
    const late: string[] = [];
    let marked = 0;
    for (const y of [1.5, 3, 6, 10])
      for (let x = -6; x <= 6; x += 1.5) {
        const current = game([personAt(0, x, -24)], [{ y }]);
        const [player] = current.players as [Player];
        for (let i = 0; i < 100 && player.attack.target < 0; i++) step(current);
        if (player.attack.target < 0) continue;
        marked++;
        for (let time = 0; time < 0.25; time += STEP) step(current);
        press(current);
        finishSwoops(current);
        if (player.attack.target !== 0) late.push(JSON.stringify({ x, y }));
      }
    expect(late).toEqual([]);
    expect(marked).toBeGreaterThan(30);
  });

  it('is not behind a wall, nor right in front of one', () => {
    const wall = (z: number, height = 10): Building => ({ x: 0, z, width: 6, depth: 1, height });
    const people = [personAt(0, 0, -13)];
    expect(targetOf(people, {}, [wall(-6)])).toBe(-1);
    expect(targetOf(people, {}, [wall(-6, 1)])).toBe(0);
    expect(targetOf(people, {}, [wall(-16)])).toBe(-1);
    expect(targetOf(people, {}, [wall(-24)])).toBe(0);
  });

  it('is the one straight ahead rather than one a little closer to the side', () => {
    expect(targetOf([personAt(0, 4, -10), personAt(1, 0, -12)])).toBe(1);
  });

  it('stays the same while the bird can reach them, even if somebody else is better', () => {
    const current = game([personAt(0, 0, -14)]);
    current.life.people.push(personAt(1, 0, -12));
    mark(current);
    expect(current.players[0]!.attack.target).toBe(0);
    current.life.people[0]!.z = 5;
    mark(current);
    expect(current.players[0]!.attack.target).toBe(1);
  });

  it.each([{ reaction: 'startled' }, { reaction: 'outraged' }, { peckSafeFor: 0.1 }] as const)(
    'is not somebody with %o',
    (changes) => expect(targetOf([personAt(0, 0, -11, changes)])).toBe(-1),
  );

  it.each(['falling', 'takingOff'] as const)('is nobody while %s', (mode) =>
    expect(targetOf([personAt(0, 0, -11)], { mode })).toBe(-1),
  );
});

describe('a swoop', () => {
  it.each([
    [1.2, -10],
    [3, -10],
    [5, -12],
    [9, -15],
    [11, -17],
  ])('from %f m reaches the head and startles the person once', (y, z) => {
    const current = game([personAt(0, 1, z)], [{ y }]);
    const [player] = current.players as [Player];
    press(current);
    expect(player.attack).toMatchObject({ phase: 'swoop', target: 0 });
    expect(finishSwoops(current)).toBeLessThan(SWOOP_TIME);
    expect(player.attack).toMatchObject({ phase: 'peck', target: 0, age: 0 });
    expect(current.life.people[0]).toMatchObject({
      reaction: 'startled',
      reactionAge: 0,
      peckSafeFor: PECK_SAFE_TIME,
      provokedBy: 0,
    });
    expect(player.score).toEqual({ ...createScore(), pecks: 1 });
  });

  it('reaches everybody who is marked, however fast and steep the bird flies', () => {
    const missed: string[] = [];
    let marked = 0;
    for (const speed of [10, 14, 20])
      for (const pitch of [-0.4, 0, 0.4])
        for (const y of [1, 2, 4, 7, 11])
          for (const x of [0, 1, 3, 5])
            for (const z of [-2, -5, -9, -13]) {
              const current = game([personAt(0, x, z)], [{ y, speed, pitch }]);
              if (current.players[0]!.attack.target < 0) continue;
              marked++;
              press(current);
              finishSwoops(current);
              if (current.players[0]!.attack.target !== 0) missed.push(JSON.stringify({ speed, pitch, y, x, z }));
            }
    expect(missed).toEqual([]);
    expect(marked).toBeGreaterThan(200);
  });

  it('ignores the player until the peck, then turns back to the old heading by itself and stops helping', () => {
    const current = game([personAt(0, 4, -14)]);
    const [player] = current.players as [Player];
    press(current);
    finishSwoops(current, { ...NOTHING, turn: -1, climb: 1 });
    expect(player.attack.target).toBe(0);
    expect(player.bird.yaw).toBeGreaterThan(0.2);
    for (let i = 0; i < 90; i++) step(current);
    expect(player.bird.yaw).toBeCloseTo(0, 1);
    expect(player.attack.returnYaw).toBeNull();
    const intent = { ...NOTHING, turn: 0.05 };
    expect(steerAttack(current.life, player, intent, mapForAttack([]), STEP)).toBe(intent);
  });

  /** A bird that has just pecked somebody to the right of its old heading, which is 0. */
  function justPecked(): [Game, Player] {
    const current = game([personAt(0, 4, -14)]);
    press(current);
    finishSwoops(current);
    const [player] = current.players as [Player];
    expect(player.attack).toMatchObject({ phase: 'peck', target: 0, returnYaw: 0 });
    return [current, player];
  }

  it.each([1, -1, 0.5, -0.5])('responds to a turn of %f after the peck as in ordinary flight', (turn) => {
    const [current, player] = justPecked();
    let free = player.bird;
    const intent = { ...NOTHING, turn };
    let least = Infinity;
    for (let i = 0; i < 60; i++) {
      free = stepBird(free, intent, STEP, []);
      step(current, intent);
      least = Math.min(least, (player.bird.yaw - free.yaw) * Math.sign(turn));
    }
    // Help towards the old heading may make the turn stronger, never weaker.
    expect(least).toBeGreaterThan(-1e-9);
    if (Math.abs(turn) === 1) expect(player.bird).toEqual(free);
  });

  it.each([
    ['a nudge of the mouse to the right', 0.15, 0.3],
    ['a nudge of the mouse to the left', -0.15, 0.3],
    ['a tap of the right key', 1, 0.1],
    ['a tap of the left key', -1, 0.1],
  ])('turns back also after %s', (_, turn, seconds) => {
    const [current, player] = justPecked();
    const { yaw } = player.bird;
    for (let time = 0; time < seconds; time += STEP) step(current, { ...NOTHING, turn });
    expect(player.attack.returnYaw).not.toBeNull();
    for (let i = 0; i < 90; i++) step(current);
    expect(yaw).toBeGreaterThan(0.2);
    expect(Math.abs(player.bird.yaw)).toBeLessThan(0.25);
  });

  it('goes on near the heading that the player has turned to, not back to the old one', () => {
    const [current, player] = justPecked();
    for (let i = 0; i < 45; i++) step(current, { ...NOTHING, turn: -1 });
    const { yaw } = player.bird;
    expect(yaw).toBeLessThan(-0.5);
    for (let i = 0; i < 90; i++) step(current);
    expect(Math.abs(player.bird.yaw - yaw)).toBeLessThan(0.4);
  });

  it('stops in time also when the player snaps at nobody meanwhile', () => {
    const [current, player] = justPecked();
    // Steering a little all the time never lets the help end early.
    const intent = { ...NOTHING, turn: 0.05 };
    const steps = Math.round(HELP_TIME / STEP);
    for (let i = 0; i < steps - 5; i++) {
      step(current, intent);
      press(current);
    }
    expect(player.attack.returnYaw).not.toBeNull();
    for (let i = 0; i < 10; i++) step(current, intent);
    expect(player.attack.returnYaw).toBeNull();
  });

  it('leaves climbing to the player while it helps back', () => {
    const current = game([personAt(0, 4, -14)]);
    const [player] = current.players as [Player];
    press(current);
    finishSwoops(current);
    const { turn, climb } = steerAttack(current.life, player, { ...NOTHING, climb: 0.7 }, mapForAttack([]), STEP);
    expect(turn).toBeLessThan(0);
    expect(climb).toBe(0.7);
  });

  it('helps past a wall on the old heading, and not for ever', () => {
    const current = game([personAt(0, 4, -14)]);
    const [player] = current.players as [Player];
    press(current);
    finishSwoops(current);
    current.solids.push({ x: player.bird.x, z: player.bird.z - 25, width: 8, depth: 8, height: 20 });
    for (let i = 0; i <= HELP_TIME / STEP + 1; i++) step(current);
    expect(player.attack.returnYaw).toBeNull();
    for (let i = 0; i < 60; i++) step(current);
    expect(player.bird.mode).toBe('flying');
  });

  it('turns past a lamp on the way back also against the player, but not past a wall, and not for ever', () => {
    const fliesInto = (width: number, turn: number, lateBy = 0) => {
      const [current, player] = justPecked();
      const intent = { ...NOTHING, turn };
      player.attack.helpFor -= lateBy;
      // Right where the player would fly.
      let there = player.bird;
      for (let i = 0; i < 45; i++) there = stepBird(there, intent, STEP, []);
      current.solids.push({ x: there.x, z: there.z, width, depth: width, height: 3.6, ...(width < 0.3 && { post: true }) });
      for (let i = 0; i < 90 && player.bird.mode === 'flying'; i++) step(current, intent);
      return player.bird.mode === 'falling';
    };
    for (const turn of [-1, -0.6, 0.6, 1]) {
      expect(fliesInto(0.24, turn), `a lamp, turning ${turn}`).toBe(false);
      expect(fliesInto(0.6, turn), `a chimney, turning ${turn}`).toBe(true);
      expect(fliesInto(0.24, turn, HELP_TIME), `a lamp later, turning ${turn}`).toBe(true);
    }
  });

  it('gives up in time when the person gets away', () => {
    const current = game([personAt(0, 0, -12)]);
    const [player] = current.players as [Player];
    press(current);
    let seconds = 0;
    for (; player.attack.phase === 'swoop' && seconds < 3; seconds += STEP) {
      current.life.people[0]!.z = player.bird.z - 12;
      step(current);
    }
    expect(seconds).toBeCloseTo(SWOOP_TIME, 1);
    expect(player.attack).toMatchObject({ phase: 'peck', target: -1 });
    expect(current.life.people[0]!.reaction).toBe('none');
  });

  it('gives up at once behind the person', () => {
    const current = game([personAt(0, 0, -12)]);
    press(current);
    step(current);
    current.life.people[0]!.z = 5;
    step(current);
    expect(current.players[0]!.attack).toMatchObject({ phase: 'peck', target: -1 });
  });

  it('ends with a crash into a building', () => {
    const current = game([personAt(0, 0, -12)]);
    press(current);
    current.solids.push({ x: 0, z: -6, width: 6, depth: 1, height: 10 });
    finishSwoops(current);
    expect(current.players[0]!.bird.mode).toBe('falling');
    expect(current.players[0]!.attack).toMatchObject({ phase: 'idle', target: -1, returnYaw: null });
    expect(current.life.people[0]!.reaction).toBe('none');
  });

  it.each([
    ['flying', 4, 14],
    ['landing', 2.5, 10],
    ['landing', 0.5, 4],
  ] as const)('out of %s at %f m goes back to flight while down is still held', (mode, y, speed) => {
    const current = game([personAt(0, 0, -9)], [{ mode, y, speed, pitch: -0.3 }]);
    const [player] = current.players as [Player];
    press(current);
    finishSwoops(current, DOWN);
    expect(player.attack.target).toBe(0);
    let lowest = Infinity;
    const modes = new Set<string>();
    for (let i = 0; i < 120; i++) {
      step(current, DOWN);
      lowest = Math.min(lowest, player.bird.y);
      modes.add(player.bird.mode);
    }
    expect([...modes]).toEqual(['flying']);
    expect(lowest).toBeGreaterThan(0.8);
    // Only a new press of down lands.
    step(current);
    step(current, DOWN);
    expect(player.bird.mode).toBe('landing');
  });
});

describe('a snap without a target', () => {
  it.each(['flying', 'landing'] as const)('leaves the path as it is while %s', (mode) => {
    const pressed = game([], [{ mode, y: 2.5 }]);
    const not = game([], [{ mode, y: 2.5 }]);
    press(pressed);
    expect(pressed.players[0]!.attack).toMatchObject({ phase: 'peck', target: -1 });
    for (let i = 0; i < 60; i++) for (const current of [pressed, not]) step(current, { ...DOWN, turn: 0.5 });
    expect(pressed.players[0]!.bird).toEqual(not.players[0]!.bird);
    expect(pressed.players[0]!.attack.phase).toBe('idle');
  });
});

describe('a peck while walking', () => {
  it('reaches somebody close ahead at once', () => {
    const current = game([personAt(0, 0, -WALK_REACH + 0.01)], [WALKING]);
    press(current);
    expect(current.players[0]!.attack).toMatchObject({ phase: 'peck', target: 0 });
    expect(current.life.people[0]!.reaction).toBe('startled');
    expect(current.players[0]!.score.pecks).toBe(1);
  });

  it.each([
    ['too far', 0, -WALK_REACH - 0.01, {}],
    ['beside the bird', 0.6, -0.1, {}],
    ['behind it', 0, 0.5, {}],
    ['below the roof it stands on', 0, -0.5, { y: 5 }],
  ])('misses somebody %s', (_, x, z, bird) => {
    const current = game([personAt(0, x, z)], [{ ...WALKING, ...bird }]);
    press(current);
    expect(current.players[0]!.attack).toMatchObject({ phase: 'peck', target: -1 });
    expect(current.life.people[0]!.reaction).toBe('none');
    expect(current.players[0]!.score.pecks).toBe(0);
  });
});

describe('the count of pecks', () => {
  it('leaves the hits and their series alone', () => {
    const current = game([personAt(0, 0, -0.5)], [WALKING]);
    const { score } = current.players[0]!;
    Object.assign(score, { hits: 5, streak: 3, bestStreak: 4, lastHitPerson: 7, lastHitAge: 1 });
    const before = { ...score };
    press(current);
    expect(score).toEqual({ ...before, pecks: 1 });
  });

  it('counts the same person again once they can be pecked again', () => {
    const current = game([personAt(0, 0, -0.5)], [WALKING]);
    const { attack, score } = current.players[0]!;
    press(current);
    current.life.people[0]!.reaction = 'none';
    current.life.people[0]!.peckSafeFor = STEP;
    Object.assign(attack, { phase: 'idle', cooldown: 0, target: 0 });
    press(current);
    expect(score.pecks).toBe(1);
    current.life.people[0]!.peckSafeFor = 0;
    Object.assign(attack, { phase: 'idle', cooldown: 0, target: 0 });
    press(current);
    expect(score.pecks).toBe(2);
  });
});

describe('somebody on a bench', () => {
  it('is marked and reached from every side from which the bird can fly on, and then stands up', () => {
    const bench: Building = { x: 0, z: -12, width: 1.6, depth: 0.4, height: 0.45 };
    const problems: string[] = [];
    let reached = 0;
    for (let yaw = 0; yaw < 2 * Math.PI; yaw += Math.PI / 4) {
      for (const y of [1.2, 2.5, 5]) {
        // The feet are in front of the bench, whichever way it faces.
        const sitter = personAt(0, -Math.sin(yaw) * 0.35, -12 + Math.cos(yaw) * 0.35, { seat: 3, walkSpeed: 0, yaw: yaw + Math.PI });
        const current = game([sitter], [{ y }], [bench]);
        const [player] = current.players as [Player];
        if (player.attack.target !== 0) problems.push(`not marked from ${y} m at ${yaw}`);
        press(current);
        finishSwoops(current);
        // The head is over the bench, and lower than that of somebody who stands.
        const { x, y: height, z } = player.bird;
        const toHead = Math.hypot(x + Math.sin(yaw) * (0.35 - SEAT_BEHIND), height - 1.51, z + 12 - Math.cos(yaw) * (0.35 - SEAT_BEHIND));
        if (toHead > 0.71) problems.push(`pecked ${toHead} m from the head, from ${y} m at ${yaw}`);
        for (let i = 0; i < 90; i++) step(current);
        if (sitter.reaction !== 'startled' || player.bird.mode !== 'flying') problems.push(`${sitter.reaction}, ${player.bird.mode} from ${y} m at ${yaw}`);
        reached++;
      }
    }
    expect(problems).toEqual([]);
    expect(reached).toBe(24);
  });

  it('is pecked by a bird that walks in front of them, or stands on the bench', () => {
    const bench: Building = { x: 0, z: -0.85, width: 1.6, depth: 0.4, height: 0.45 };
    const sitter = { seat: 0, walkSpeed: 0, yaw: Math.PI };
    expect(targetOf([personAt(0, 0.3, -0.5, sitter)], WALKING, [bench])).toBe(0);
    // The feet are in reach, but not the body.
    expect(targetOf([personAt(0, 0.3, -0.7, sitter)], WALKING)).toBe(-1);
    expect(targetOf([personAt(0, 0.3, -0.7, { ...sitter, seat: -1 })], WALKING)).toBe(0);
    const onBench = { ...WALKING, x: -0.3, y: 0.45 + STAND_HEIGHT, z: -0.8, yaw: Math.PI / 2 };
    expect(targetOf([personAt(0, 0.3, -0.5, sitter)], onBench, [bench])).toBe(0);
  });
});

describe('furniture', () => {
  const bench: Building = { x: 0, z: 0, width: 1.6, depth: 0.4, height: 0.45 };

  it('does not keep a bird that stands on a bench or a bin from pecking, nor one that stands behind a trunk', () => {
    const on = (height: number): Partial<BirdState> => ({ ...WALKING, y: height + STAND_HEIGHT });
    const people = [personAt(0, 0, -0.7)];
    expect(targetOf(people, on(0.45), [bench])).toBe(0);
    expect(targetOf(people, on(0.75), [{ ...bench, width: 0.45, depth: 0.45, height: 0.75 }])).toBe(0);
    expect(targetOf(people, { ...WALKING, z: 0.1 }, [{ ...bench, z: -0.3, width: 0.3, depth: 0.3, height: 3.4 }])).toBe(-1);
  });

  it('keeps the mark off somebody whom the bird could reach only through a trunk', () => {
    const trunk: Building = { x: 0, z: -9, width: 0.3, depth: 0.3, height: 3.4 };
    expect(targetOf([personAt(0, 0, -13)], { y: 3 }, [trunk])).toBe(-1);
    expect(targetOf([personAt(0, 0, -13)], { y: 3 }, [{ ...trunk, x: 1.5 }])).toBe(0);
  });
});

describe('startAttack', () => {
  it.each(['falling', 'takingOff'] as const)('loses a press while %s', (mode) => {
    const current = game([personAt(0, 0, -11)], [{ mode }]);
    press(current);
    expect(current.players[0]!.attack).toEqual(createAttack());
  });

  it('attacks again only after the cooldown, and marks nobody before', () => {
    const people = [personAt(0, 0, -0.5), personAt(1, 0.1, -0.5)];
    const current = game(people, [WALKING]);
    const { attack } = current.players[0]!;
    press(current);
    const first = attack.target;
    const steps = Math.round(ATTACK_COOLDOWN / STEP);
    for (let i = 1; i < steps; i++) {
      step(current);
      press(current);
    }
    expect(attack.target).toBe(-1);
    expect(people.filter(({ reaction }) => reaction === 'startled')).toHaveLength(1);
    step(current);
    step(current);
    expect(attack).toMatchObject({ phase: 'idle', target: 1 - first });
    press(current);
    expect(people.filter(({ reaction }) => reaction === 'startled')).toHaveLength(2);
  });

  it('snaps for a moment', () => {
    const current = game([]);
    press(current);
    for (let time = STEP; time < PECK_DURATION - STEP; time += STEP) step(current);
    expect(current.players[0]!.attack.phase).toBe('peck');
    for (let i = 0; i < 3; i++) step(current);
    expect(current.players[0]!.attack.phase).toBe('idle');
  });
});

describe('two players with the same target', () => {
  it('lets only the first to arrive peck; the other snaps and flies on', () => {
    const current = game([personAt(0, 0, -11)], [{ z: 2 }, { x: 0.5 }]);
    const [late, early] = current.players as [Player, Player];
    press(current, 0);
    press(current, 1);
    expect([late.attack.phase, early.attack.phase]).toEqual(['swoop', 'swoop']);
    finishSwoops(current);
    expect(early.attack).toMatchObject({ phase: 'peck', target: 0 });
    expect(late.attack).toMatchObject({ phase: 'peck', target: -1 });
    expect(late.bird.mode).toBe('flying');
    expect([late.score.pecks, early.score.pecks]).toEqual([0, 1]);
    expect(current.life.people[0]!.provokedBy).toBe(1);
  });

  it('gives a tie on the ground to the first player', () => {
    const current = game([personAt(0, 0, -0.6)], [WALKING, { ...WALKING, z: -1.2, yaw: Math.PI }]);
    expect(current.players.map(({ attack }) => attack.target)).toEqual([0, 0]);
    press(current, 0);
    press(current, 1);
    expect(current.players.map(({ attack }) => attack.target)).toEqual([0, -1]);
    expect(current.players.map(({ score }) => score.pecks)).toEqual([1, 0]);
    expect(current.life.people[0]!.provokedBy).toBe(0);
  });
});

describe('around a river', () => {
  const overRiver = (more: Partial<BirdState>): Partial<BirdState> => ({ x: 30, y: 2, z: 0, yaw: Math.PI, ...more });
  const river = [...CHANNEL];

  it('reaches everybody who is marked on a quay or a bridge, from the water and from the street', () => {
    const missed: string[] = [];
    const marked = { quay: 0, bridge: 0 };
    const attackFrom = (place: keyof typeof marked, person: Person, bird: Partial<BirdState>) => {
      const current = game([person], [bird], river);
      if (current.players[0]!.attack.target < 0) return;
      marked[place]++;
      press(current);
      finishSwoops(current);
      if (current.players[0]!.attack.target !== 0) missed.push(JSON.stringify({ person: [person.x, person.z], bird }));
    };
    for (const speed of [10, 14, 20])
      for (const pitch of [-0.3, 0, 0.4])
        for (const y of [-2, -0.5, 1, 2, 5])
          for (const from of [-7, -2, 3]) {
            attackFrom('quay', personAt(0, 32, SHORE + 0.6), overRiver({ y, z: from, speed, pitch }));
            attackFrom('bridge', personAt(0, 4, 2), overRiver({ x: 15 + from, y, yaw: -EAST, speed, pitch }));
          }
    expect(missed).toEqual([]);
    expect(Math.min(...Object.values(marked))).toBeGreaterThan(20);
  });

  it('marks nobody on the bridge above the bird', () => {
    for (const from of [6, 4, 2])
      for (const y of [-2.5, -1.5, -0.8])
        for (const pitch of [0, 0.5])
          expect(targetOf([personAt(0, 0, 4)], overRiver({ x: from, y, z: 4, yaw: -EAST, pitch, speed: 10 }), river)).toBe(-1);
  });

  it('marks nobody while the bird floats, however close, and does on the quay and the bridge', () => {
    const close = [personAt(0, 30, SHORE + 0.2), personAt(1, 0, 4.5)];
    const walking = { ...WALKING, yaw: Math.PI, x: 30 };
    expect(targetOf(close, { ...FLOATING, yaw: Math.PI, z: SHORE - 0.2 }, river)).toBe(-1);
    expect(targetOf(close, { ...FLOATING, yaw: Math.PI, x: 0, z: 4 }, river)).toBe(-1);
    expect(targetOf([personAt(0, 30, SHORE + 0.9)], { ...walking, z: SHORE + 0.2 }, river)).toBe(0);
    expect(targetOf(close, { ...walking, x: 0, z: 4 }, river)).toBe(1);
  });

  it('keeps the size of the water, and has it as the ground between posts', () => {
    const post: Building = { x: 30, z: 9, width: 0.2, depth: 0.2, height: 4, post: true };
    const map = mapForAttack([...river, post]);
    for (const near of [map.near, map.roomy, map.posts]) {
      expect(near(30, 0).filter(({ water }) => water)).toEqual(CHANNEL.filter(({ water }) => water));
    }
    expect(map.posts(30, 0)).toHaveLength(2);
    expect(map.posts(30, 0).find((solid) => solid.post)!.width).toBeCloseTo(0.4);
  });

  it('turns past a post that stands in the channel, also below the street', () => {
    for (const y of [-2, 1]) {
      const crashes = (helpFor: number) => {
        const post: Building = { x: 36, z: 0.05, width: 0.24, depth: 0.24, height: 3, post: true };
        const current = game([], [overRiver({ y, yaw: EAST })], [...river, post]);
        const [player] = current.players as [Player];
        player.attack.helpFor = helpFor;
        for (let i = 0; i < 40; i++) step(current);
        return player.bird.mode === 'falling';
      };
      expect(crashes(0)).toBe(true);
      expect(crashes(HELP_TIME)).toBe(false);
    }
  });

  it('leaves the turn to the player where there is water but no post', () => {
    const current = game([], [overRiver({ y: -2, yaw: EAST })], river);
    const [player] = current.players as [Player];
    player.attack.helpFor = HELP_TIME;
    const intent = { ...NOTHING, turn: 1 };
    expect(steerAttack(current.life, player, intent, mapForAttack(river), STEP)).toBe(intent);
  });
});
