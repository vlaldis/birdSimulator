import type { Building } from './city';
import type { WaterCell } from './river';

/** Between two buildings: a pavement, the road and a pavement. */
export const STREET = 14;
export const PAVEMENT = 3.5;
/** From the wall to the line that people walk along. They keep to the wall side, and the furniture to the kerb side. */
export const WALK_LINE = 1.55;
/** Where furniture stands, measured from the wall. */
export const FURNITURE_STRIP = { min: 2.85, max: 3.4 } as const;
/** How far from the middle of a side of a block it may stand, which keeps corners and zebras free. */
export const FURNITURE_REACH = 6;
/** Distance from the middle of a crossing along a street. */
export const ZEBRA_START = 5.7;
/** Size along the street. */
export const ZEBRA_LENGTH = 2.8;

export interface WalkNode {
  x: number;
  z: number;
  links: readonly { to: number; crossing: boolean }[];
}

/** Sides of a block, clockwise seen from above: the direction out of the block, and the direction of the walk. */
export const SIDES = [
  { outX: 0, outZ: -1, alongX: 1, alongZ: 0 },
  { outX: 1, outZ: 0, alongX: 0, alongZ: 1 },
  { outX: 0, outZ: 1, alongX: -1, alongZ: 0 },
  { outX: -1, outZ: 0, alongX: 0, alongZ: -1 },
] as const;

const sortedUnique = (values: readonly number[]) => [...new Set(values)].sort((a, b) => a - b);

/**
 * Where people walk: a loop around every block, `WALK_LINE` from its walls, and links over the zebras between
 * blocks. Takes a regular grid of buildings, without the chimneys and other boxes on their roofs, and the `cells` of
 * the same grid that are water. Around those the loop runs along the quays and over the bridges. Where two of them are
 * joined it goes straight on to the next block, or turns at an inner corner of the shore.
 */
export function createWalkGraph(buildings: readonly Building[], cells: readonly WaterCell[] = []): readonly WalkNode[] {
  const all: readonly (Pick<WaterCell, 'x' | 'z' | 'width' | 'depth'> & Partial<WaterCell>)[] = [...buildings, ...cells];
  const columns = sortedUnique(all.map(({ x }) => x));
  const rows = sortedUnique(all.map(({ z }) => z));
  const keyOf = (column: number, row: number) => `${column},${row}`;
  const blocks = new Set(all.map(({ x, z }) => keyOf(columns.indexOf(x), rows.indexOf(z))));
  const water = new Set(cells.map(({ x, z }) => keyOf(columns.indexOf(x), rows.indexOf(z))));

  const nodes: { x: number; z: number; links: { to: number; crossing: boolean }[] }[] = [];
  const link = (a: number, b: number, crossing: boolean) => {
    nodes[a]!.links.push({ to: b, crossing });
    nodes[b]!.links.push({ to: a, crossing });
  };
  /** One end of each zebra, until the block on the other side of the road is reached. */
  const openZebras = new Map<string, number>();
  /** The same for each place halfway between two joined blocks, where the quay of one goes on along the other. */
  const openQuays = new Map<string, number>();
  const linkAt = (place: string, node: number) => {
    const opposite = openQuays.get(place);
    if (opposite === undefined) openQuays.set(place, node);
    else link(node, opposite, false);
  };

  for (const { x, z, width, depth, sides } of all) {
    const column = columns.indexOf(x);
    const row = rows.indexOf(z);
    /** The loop: nodes, places where it goes on along the next block, and null where it is interrupted. */
    const stops: (number | string | null)[] = [];
    const loopX = width / 2 + WALK_LINE;
    const loopZ = depth / 2 + WALK_LINE;
    const zebraFromCrossing = ZEBRA_START + ZEBRA_LENGTH / 2;
    const zebraX = (width + STREET) / 2 - zebraFromCrossing;
    const zebraZ = (depth + STREET) / 2 - zebraFromCrossing;

    SIDES.forEach(({ outX, outZ, alongX, alongZ }, side) => {
      const isJoined = sides?.[side] === 'joined';
      const isJoinedBefore = sides?.[(side + 3) % 4] === 'joined';
      const cornerX = x + (outX - alongX) * loopX;
      const cornerZ = z + (outZ - alongZ) * loopZ;
      // On the line of this side, halfway to the block before it, and on the line of the side before, halfway to the next.
      const onThisLine = `${x + outX * loopX - (alongX * (width + STREET)) / 2},${z + outZ * loopZ - (alongZ * (depth + STREET)) / 2}`;
      const onLineBefore = `${x - alongX * loopX + (outX * (width + STREET)) / 2},${z - alongZ * loopZ + (outZ * (depth + STREET)) / 2}`;
      if (isJoined && isJoinedBefore) {
        stops.push(null);
        if (!water.has(keyOf(column + outX - alongX, row + outZ - alongZ))) {
          const node = nodes.push({ x: cornerX, z: cornerZ, links: [] }) - 1;
          linkAt(onThisLine, node);
          linkAt(onLineBefore, node);
        }
      } else if (isJoined) stops.push(onLineBefore, null);
      else if (isJoinedBefore) stops.push(null, onThisLine);
      else {
        stops.push(nodes.length);
        nodes.push({ x: cornerX, z: cornerZ, links: [] });
      }
      if (isJoined || !blocks.has(keyOf(column + outX, row + outZ))) return;
      for (const end of [-1, 1]) {
        // The corner of the block at this end of the side, and the crossing beside it.
        const signX = outX + alongX * end;
        const signZ = outZ + alongZ * end;
        const crossingX = column + (signX > 0 ? 1 : 0);
        const crossingZ = row + (signZ > 0 ? 1 : 0);
        if ((crossingX + crossingZ) % 2) continue;
        const node = nodes.length;
        stops.push(node);
        nodes.push({
          x: x + outX * loopX + alongX * end * zebraX,
          z: z + outZ * loopZ + alongZ * end * zebraZ,
          links: [],
        });
        const zebra = outX ? `${crossingX},${crossingZ},x,${signZ}` : `${crossingX},${crossingZ},z,${signX}`;
        const opposite = openZebras.get(zebra);
        if (opposite === undefined) openZebras.set(zebra, node);
        else link(node, opposite, true);
      }
    });
    stops.forEach((stop, i) => {
      const next = stops[(i + 1) % stops.length] ?? null;
      if (stop === null || next === null) return;
      if (typeof stop === 'string') {
        // Never both: a side between two joined ones has a zebra on it.
        if (typeof next === 'number') linkAt(stop, next);
      } else if (typeof next === 'string') linkAt(next, stop);
      else link(stop, next, false);
    });
  }
  return nodes;
}
