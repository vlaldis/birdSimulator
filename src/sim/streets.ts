import type { Building } from './city';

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
 * blocks. Takes a regular grid of buildings, without the chimneys and other boxes on their roofs.
 */
export function createWalkGraph(buildings: readonly Building[]): readonly WalkNode[] {
  const columns = sortedUnique(buildings.map(({ x }) => x));
  const rows = sortedUnique(buildings.map(({ z }) => z));
  const keyOf = (column: number, row: number) => `${column},${row}`;
  const blocks = new Set(buildings.map(({ x, z }) => keyOf(columns.indexOf(x), rows.indexOf(z))));

  const nodes: { x: number; z: number; links: { to: number; crossing: boolean }[] }[] = [];
  const link = (a: number, b: number, crossing: boolean) => {
    nodes[a]!.links.push({ to: b, crossing });
    nodes[b]!.links.push({ to: a, crossing });
  };
  /** One end of each zebra, until the block on the other side of the road is reached. */
  const openZebras = new Map<string, number>();

  for (const { x, z, width, depth } of buildings) {
    const column = columns.indexOf(x);
    const row = rows.indexOf(z);
    const first = nodes.length;
    const loopX = width / 2 + WALK_LINE;
    const loopZ = depth / 2 + WALK_LINE;
    const zebraFromCrossing = ZEBRA_START + ZEBRA_LENGTH / 2;
    const zebraX = (width + STREET) / 2 - zebraFromCrossing;
    const zebraZ = (depth + STREET) / 2 - zebraFromCrossing;

    for (const { outX, outZ, alongX, alongZ } of SIDES) {
      nodes.push({ x: x + (outX - alongX) * loopX, z: z + (outZ - alongZ) * loopZ, links: [] });
      if (!blocks.has(keyOf(column + outX, row + outZ))) continue;
      for (const end of [-1, 1]) {
        // The corner of the block at this end of the side, and the crossing beside it.
        const signX = outX + alongX * end;
        const signZ = outZ + alongZ * end;
        const crossingX = column + (signX > 0 ? 1 : 0);
        const crossingZ = row + (signZ > 0 ? 1 : 0);
        if ((crossingX + crossingZ) % 2) continue;
        const node = nodes.length;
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
    }
    for (let node = first; node < nodes.length; node++) link(node, node + 1 < nodes.length ? node + 1 : first, false);
  }
  return nodes;
}
