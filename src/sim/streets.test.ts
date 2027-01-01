import { describe, expect, it } from 'vitest';
import { CITY } from './city';
import { createWalkGraph, PAVEMENT, STREET, ZEBRA_LENGTH, ZEBRA_START } from './streets';

const graph = createWalkGraph(CITY);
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

  it('runs along the axes, in the middle of the pavement', () => {
    for (const { from, to, crossing } of links) {
      expect(Math.min(Math.abs(from.x - to.x), Math.abs(from.z - to.z))).toBeCloseTo(0, 9);
      if (crossing) continue;
      const across = Math.abs(from.x - to.x) < 1e-9 ? from.x : from.z;
      expect(fromStreet(across)).toBeCloseTo(STREET / 2 - PAVEMENT / 2, 9);
    }
  });

  it('never leads through a building', () => {
    for (const { from, to } of links) {
      const blocked = CITY.some(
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
