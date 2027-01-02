/** An outline on the ground: x and z, counter-clockwise seen from above. */
export type Outline = readonly (readonly [x: number, z: number])[];

/** An axis-aligned rectangle on the ground; x and z are the centre. */
export interface Area {
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
}

const CORNER_SEGMENTS = 4;

export const rectangle = ({ x, z, width, depth }: Area): Outline => [
  [x - width / 2, z - depth / 2],
  [x - width / 2, z + depth / 2],
  [x + width / 2, z + depth / 2],
  [x + width / 2, z - depth / 2],
];

export const contains = ({ x, z, width, depth }: Area, px: number, pz: number): boolean =>
  Math.abs(px - x) < width / 2 && Math.abs(pz - z) < depth / 2;

export const sortedUnique = (values: readonly number[]): number[] => [...new Set(values)].sort((a, b) => a - b);

/** The edges of these areas along one axis. */
export const edgesOf = (areas: readonly Area[], axis: 'x' | 'z'): number[] =>
  sortedUnique(
    areas.flatMap(({ x, z, width, depth }) => (axis === 'x' ? [x - width / 2, x + width / 2] : [z - depth / 2, z + depth / 2])),
  );

/** One outline around each connected part of `areas` without `gaps`. Parts have no holes and do not meet at a corner only. */
export function outlinesOf(areas: readonly Area[], gaps: readonly Area[] = []): Outline[] {
  const xs = edgesOf([...areas, ...gaps], 'x');
  const zs = edgesOf([...areas, ...gaps], 'z');
  const isInside = (column: number, row: number) => {
    const [x0, x1, z0, z1] = [xs[column], xs[column + 1], zs[row], zs[row + 1]];
    if (x0 === undefined || x1 === undefined || z0 === undefined || z1 === undefined) return false;
    const isIn = (area: Area) => contains(area, (x0 + x1) / 2, (z0 + z1) / 2);
    return areas.some(isIn) && !gaps.some(isIn);
  };
  type Corner = readonly [column: number, row: number];
  /** Edges with the inside on their left, by where they start. */
  const edges = new Map<string, { from: Corner; to: Corner }>();
  const addEdge = (from: Corner, to: Corner) => edges.set(from.join(), { from, to });
  for (let column = 0; column + 1 < xs.length; column++) {
    for (let row = 0; row + 1 < zs.length; row++) {
      if (!isInside(column, row)) continue;
      if (!isInside(column - 1, row)) addEdge([column, row], [column, row + 1]);
      if (!isInside(column, row + 1)) addEdge([column, row + 1], [column + 1, row + 1]);
      if (!isInside(column + 1, row)) addEdge([column + 1, row + 1], [column + 1, row]);
      if (!isInside(column, row - 1)) addEdge([column + 1, row], [column, row]);
    }
  }
  const outlines: Outline[] = [];
  for (const [start] of edges) {
    const loop: Corner[] = [];
    for (let edge = edges.get(start); edge; edge = edges.get(edge.to.join())) {
      edges.delete(edge.from.join());
      loop.push(edge.from);
    }
    const corners = loop.filter((_, i) => {
      const before = loop.at(i - 1)!;
      const after = loop[(i + 1) % loop.length]!;
      return before[0] !== after[0] && before[1] !== after[1];
    });
    if (corners.length > 0) outlines.push(corners.map(([column, row]) => [xs[column]!, zs[row]!] as const));
  }
  return outlines;
}

/** One side of an outline with right angles. */
export interface Edge {
  readonly from: readonly [x: number, z: number];
  readonly length: number;
  /** Direction of the outline. */
  readonly along: readonly [x: number, z: number];
  /** Out of the outline. */
  readonly out: readonly [x: number, z: number];
  /** Whether the outline turns away from its inside at the start and at the end, as at the inner corner of an L. */
  readonly isInnerStart: boolean;
  readonly isInnerEnd: boolean;
}

export function edgesAlong(outline: Outline): Edge[] {
  const edges = outline.map((from, i) => {
    const to = outline[(i + 1) % outline.length]!;
    const length = Math.abs(to[0] - from[0]) + Math.abs(to[1] - from[1]);
    const along = [(to[0] - from[0]) / length, (to[1] - from[1]) / length] as const;
    return { from, length, along, out: [-along[1], along[0]] as const };
  });
  const isInner = (before: number, after: number) => {
    const { out } = edges.at(before)!;
    const { along } = edges[after % edges.length]!;
    return out[0] * along[0] + out[1] * along[1] > 0;
  };
  return edges.map((edge, i) => ({ ...edge, isInnerStart: isInner(i - 1, i), isInnerEnd: isInner(i, i + 1) }));
}

/**
 * An outline with right angles moved outwards `by` metres, with round corners: of one radius where it turns around its
 * inside, and of the other at inner corners. All results for one outline have the same number of points.
 */
export function grownOutline(outline: Outline, by: number, radius: number, innerRadius = radius): Outline {
  const edges = edgesAlong(outline);
  return edges.flatMap(({ from, out, isInnerStart }, i) => {
    const before = edges.at(i - 1)!.out;
    const side = isInnerStart ? -1 : 1;
    const arc = isInnerStart ? innerRadius : radius;
    const centre = [0, 1].map((axis) => from[axis]! + (before[axis]! + out[axis]!) * (by - side * arc));
    return Array.from({ length: CORNER_SEGMENTS + 1 }, (_, step): [number, number] => {
      const angle = ((step / CORNER_SEGMENTS) * Math.PI) / 2;
      const at = (axis: 0 | 1) => centre[axis]! + side * arc * (before[axis] * Math.cos(angle) + out[axis] * Math.sin(angle));
      return [at(0), at(1)];
    });
  });
}

/** The convex parts of a convex outline that lie outside an area. */
export function withoutArea(outline: Outline, { x, z, width, depth }: Area): Outline[] {
  const parts: Outline[] = [];
  let rest = outline;
  for (const [axis, limit, side] of [[0, x - width / 2, -1], [0, x + width / 2, 1], [1, z - depth / 2, -1], [1, z + depth / 2, 1]] as const) {
    const outside = (point: Outline[number]) => (point[axis] - limit) * side;
    const keep = (sign: 1 | -1) =>
      rest.flatMap((point, i) => {
        const next = rest[(i + 1) % rest.length]!;
        const [a, b] = [outside(point), outside(next)];
        const kept: (readonly [number, number])[] = a * sign >= 0 ? [point] : [];
        if (a * b < 0) {
          // The same for both neighbours that share this edge, whatever their direction.
          const isForward = point[0] < next[0] || (point[0] === next[0] && point[1] < next[1]);
          const [p, q, d, e] = isForward ? [point, next, a, b] : [next, point, b, a];
          const share = d / (d - e);
          kept.push([p[0] + (q[0] - p[0]) * share, p[1] + (q[1] - p[1]) * share]);
        }
        return kept;
      });
    const cut = keep(1);
    if (cut.length > 2) parts.push(cut);
    rest = keep(-1);
    if (rest.length < 3) break;
  }
  return parts;
}
