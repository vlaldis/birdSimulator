import { describe, expect, it } from 'vitest';
import { CITY } from './city';
import { MAX_SIDE } from './people';
import { RIVER } from './river';
import { createWalkGraph, PAVEMENT, STREET, WALK_LINE, ZEBRA_LENGTH, ZEBRA_START } from './streets';

/** As if the city had no river: a house in every block. */
const GRID = [...CITY, ...RIVER.cells.map(({ x, z, width, depth }) => ({ x, z, width, depth, height: 10 }))];
const graph = createWalkGraph(GRID);
const BLOCK = 30;
const HALF_CITY = 7 * BLOCK;
const links = graph.flatMap((from, index) => from.links.map(({ to, crossing }) => ({ index, from, to: graph[to]!, crossing })));

/** Distance from the middle of the nearest street along one axis. */
const fromStreet = (value: number) => Math.abs(value - Math.round(value / BLOCK) * BLOCK);

describe('createWalkGraph', () => {
  it('connects the whole city, both ways', () => {
    const reached = new Set([0]);
    const open = [0];
    for (let node = open.pop(); node !== undefined; node = open.pop()) {
      for (const { to } of graph[node]!.links) {
        if (!reached.has(to)) open.push(to);
        reached.add(to);
      }
    }
    expect(reached.size).toBe(graph.length);
    for (const { index, to } of links) expect(to.links.some((link) => link.to === index)).toBe(true);
  });

  it('gives every node a way on other than back', () => {
    for (const node of graph) {
      expect(node.links.length).toBeGreaterThanOrEqual(2);
      expect(new Set(node.links.map(({ to }) => to)).size).toBe(node.links.length);
    }
  });

  it('runs along the axes, on the walking line', () => {
    for (const { from, to, crossing } of links) {
      expect(Math.min(Math.abs(from.x - to.x), Math.abs(from.z - to.z))).toBeCloseTo(0, 9);
      if (crossing) continue;
      const across = Math.abs(from.x - to.x) < 1e-9 ? from.x : from.z;
      expect(fromStreet(across)).toBeCloseTo(STREET / 2 - WALK_LINE, 9);
    }
  });

  it('never leads through a building', () => {
    for (const { from, to } of links) {
      const blocked = GRID.some(
        ({ x, z, width, depth }) =>
          Math.min(from.x, to.x) < x + width / 2 + 1 &&
          Math.max(from.x, to.x) > x - width / 2 - 1 &&
          Math.min(from.z, to.z) < z + depth / 2 + 1 &&
          Math.max(from.z, to.z) > z - depth / 2 - 1,
      );
      expect(blocked).toBe(false);
    }
  });

  it('crosses roads only in the middle of a zebra, at every second crossing', () => {
    const crossings = links.filter(({ crossing }) => crossing);
    // One zebra between every two neighbouring blocks, each way.
    expect(crossings).toHaveLength(2 * 2 * 14 * 13);
    for (const { from, to } of crossings) {
      const alongX = Math.abs(from.z - to.z) < 1e-9;
      // The street runs across the link.
      const [onStreet, along] = alongX ? [(from.x + to.x) / 2, from.z] : [(from.z + to.z) / 2, from.x];
      expect(fromStreet(onStreet)).toBeCloseTo(0, 9);
      expect(fromStreet(along)).toBeCloseTo(ZEBRA_START + ZEBRA_LENGTH / 2, 9);
      const index = (value: number) => Math.round((value + HALF_CITY) / BLOCK);
      expect((index(onStreet) + index(along)) % 2).toBe(0);
    }
  });

  it('leaves out the pavement around the edge of the city', () => {
    for (const { x, z } of graph) expect(Math.max(Math.abs(x), Math.abs(z))).toBeLessThan(HALF_CITY - STREET / 2 + PAVEMENT);
  });

  it('makes a plain loop around a single block', () => {
    const single = createWalkGraph([{ x: 5, z: 5, width: 16, depth: 16, height: 10 }]);
    expect(single).toHaveLength(4);
    for (const node of single) expect(node.links).toHaveLength(2);
  });
});

describe('createWalkGraph along a river', () => {
  const { cells, water, bridges } = RIVER;
  const river = createWalkGraph(CITY, cells);
  const riverLinks = river.flatMap((from, index) =>
    from.links.map(({ to, crossing }) => ({ index, from, toIndex: to, to: river[to]!, crossing })),
  );
  const nodeAt = (x: number, z: number) => river.findIndex((node) => Math.hypot(node.x - x, node.z - z) < 1e-6);
  const areLinked = (a: number, b: number) => a >= 0 && b >= 0 && river[a]!.links.some(({ to }) => to === b);

  it('changes nothing without water', () => expect(createWalkGraph(GRID, [])).toEqual(graph));

  it('is one piece, both ways, with a way on from every node', () => {
    const reached = new Set([0]);
    const open = [0];
    for (let node = open.pop(); node !== undefined; node = open.pop()) {
      for (const { to } of river[node]!.links) {
        if (!reached.has(to)) open.push(to);
        reached.add(to);
      }
    }
    expect(reached.size).toBe(river.length);
    for (const { index, to } of riverLinks) expect(to.links.some((link) => link.to === index)).toBe(true);
    for (const node of river) {
      expect(node.links.length).toBeGreaterThanOrEqual(2);
      expect(new Set(node.links.map(({ to }) => to)).size).toBe(node.links.length);
    }
  });

  it('runs along the axes and never through a house', () => {
    for (const { from, to } of riverLinks) {
      expect(Math.min(Math.abs(from.x - to.x), Math.abs(from.z - to.z))).toBeCloseTo(0, 9);
      for (const { x, z, width, depth } of CITY) {
        const gapX = Math.max(Math.min(from.x, to.x) - x, x - Math.max(from.x, to.x)) - width / 2;
        const gapZ = Math.max(Math.min(from.z, to.z) - z, z - Math.max(from.z, to.z)) - depth / 2;
        if (gapX < 1.5 && gapZ < 1.5) expect.unreachable(`${from.x}, ${from.z} to ${to.x}, ${to.z}`);
      }
    }
  });

  it('keeps people on the quays and the bridges', () => {
    const decks = bridges.map(({ deck }) => deck);
    const isOn = (x: number, z: number, room: number) => (box: { x: number; z: number; width: number; depth: number }) =>
      Math.abs(x - box.x) < box.width / 2 + room && Math.abs(z - box.z) < box.depth / 2 + room;
    let onBridges = 0;
    for (const { from, to } of riverLinks) {
      const length = Math.hypot(to.x - from.x, to.z - from.z);
      const [dx, dz] = [(to.x - from.x) / length, (to.z - from.z) / length];
      for (let along = -MAX_SIDE; along <= length + MAX_SIDE; along += 0.5) {
        for (const aside of [-MAX_SIDE, 0, MAX_SIDE]) {
          const x = from.x + dx * along - dz * aside;
          const z = from.z + dz * along + dx * aside;
          if (!water.some(isOn(x, z, 0.5))) continue;
          // Over water, or right beside it, only where there is a bridge, and not at its edge.
          const deck = decks.find(isOn(x, z, 0.6));
          if (!deck) expect.unreachable(`${x}, ${z}`);
          const across = deck.width === STREET ? Math.abs(x - deck.x) : Math.abs(z - deck.z);
          const isOverWater = water.some(isOn(x, z, 0));
          if (isOverWater) expect(across).toBeLessThanOrEqual(STREET / 2 - 0.5);
          if (isOverWater) onBridges++;
        }
      }
    }
    expect(onBridges).toBeGreaterThan(0);
  });

  it('leads over both pavements of every bridge', () => {
    for (const { along, deck } of bridges) {
      const half = (along === 'x' ? deck.width : deck.depth) / 2;
      for (const side of [-1, 1]) {
        const across = side * (STREET / 2 - WALK_LINE);
        for (const at of [-half + 0.1, 0, half - 0.1]) {
          const [x, z] = along === 'x' ? [deck.x + at, deck.z + across] : [deck.x + across, deck.z + at];
          const isThere = riverLinks.some(
            ({ from, to }) =>
              Math.abs(Math.hypot(from.x - x, from.z - z) + Math.hypot(to.x - x, to.z - z) - Math.hypot(from.x - to.x, from.z - to.z)) < 1e-9,
          );
          // Beyond the outer pavement of the last bridge is the edge of the city.
          expect(isThere).toBe(!(deck.x === 210 && side === 1));
        }
      }
    }
  });

  it('goes straight on along the quay past a street that ends there', () => {
    const past = riverLinks.filter(({ from, to }) => from.z === to.z && Math.abs(from.z + 24.55) < 1e-6 && from.x < -30 && to.x > -30);
    expect(past).toHaveLength(1);
    expect(past[0]!.crossing).toBe(false);
  });

  it('turns at the inner corners of the shore', () => {
    // North-east of the first bend, where the river leaves the housing estate, and north-west of the last one.
    for (const [x, z, alongX, alongZ] of [[-95.45, -24.55, 1, -1], [95.45, -5.45, -1, 1]] as const) {
      const node = nodeAt(x, z);
      expect(node).toBeGreaterThanOrEqual(0);
      const ways = river[node]!.links.map(({ to }) => [Math.sign(Math.round(river[to]!.x - x)), Math.sign(Math.round(river[to]!.z - z))]);
      expect(ways).toHaveLength(2);
      expect(ways).toContainEqual([alongX, 0]);
      expect(ways).toContainEqual([0, alongZ]);
    }
  });

  it('crosses the mouth of the harbour in one go, with no block beyond the bridge', () => {
    const [north, south] = [nodeAt(204.55, 95.45), nodeAt(204.55, 144.55)];
    expect(areLinked(north, south)).toBe(true);
    expect(river.filter(({ x }) => x > 205)).toEqual([]);
  });

  it('has a zebra between every two blocks that are not joined', () => {
    const joined = cells.flatMap(({ sides }) => sides).filter((side) => side === 'joined').length;
    expect(joined).toBe(2 * 18);
    expect(riverLinks.filter(({ crossing }) => crossing)).toHaveLength(2 * 2 * 14 * 13 - joined);
  });
});
