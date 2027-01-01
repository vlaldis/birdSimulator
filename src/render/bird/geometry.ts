import * as THREE from 'three';

export type Point = readonly [x: number, y: number, z: number];

/** Collects coloured triangles into one flat-shaded geometry. */
export class FacetBuilder {
  private readonly positions: number[] = [];
  private readonly colors: number[] = [];
  private readonly normal = new THREE.Vector3();
  private readonly edge = new THREE.Vector3();

  triangle(a: Point, b: Point, c: Point, color: THREE.Color): void {
    // Neighbouring facets differ slightly in brightness, so that evenly lit areas do not look like plastic.
    let shade = 0.95 + 0.1 * ((this.positions.length * 0.0687) % 1);
    // Undersides are painted lighter, as on real birds; the dim light from the ground would leave them black.
    this.normal.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(this.edge.set(c[0] - a[0], c[1] - a[1], c[2] - a[2])).normalize();
    shade *= 1 + 1.3 * Math.max(0, -this.normal.y);
    this.positions.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) this.colors.push(color.r * shade, color.g * shade, color.b * shade);
  }

  /** Corners counter-clockwise seen from outside. */
  quad(a: Point, b: Point, c: Point, d: Point, color: THREE.Color): void {
    this.triangle(a, b, c, color);
    this.triangle(a, c, d, color);
  }

  /**
   * Skin over rings with equal point counts, ordered along an axis; the points of each ring run
   * counter-clockwise seen from the end of that axis. Both ends are closed.
   */
  loft(rings: Point[][], colorAt: (ring: number, segment: number) => THREE.Color): void {
    const size = rings[0]!.length;
    for (let r = 0; r + 1 < rings.length; r++) {
      const near = rings[r]!;
      const far = rings[r + 1]!;
      for (let s = 0; s < size; s++) {
        const next = (s + 1) % size;
        this.quad(near[s]!, near[next]!, far[next]!, far[s]!, colorAt(r, s));
      }
    }
    const first = rings[0]!;
    const last = rings[rings.length - 1]!;
    for (let s = 1; s + 1 < size; s++) {
      this.triangle(first[0]!, first[s + 1]!, first[s]!, colorAt(0, s));
      this.triangle(last[0]!, last[s]!, last[s + 1]!, colorAt(rings.length - 2, s));
    }
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.computeVertexNormals();
    return geometry;
  }
}

/** Cross-section between a top and a bottom point in the YZ plane; top and bottom may lie at different Z. */
export interface Section {
  top: readonly [y: number, z: number];
  bottom: readonly [y: number, z: number];
  halfWidth: number;
}

/** Elliptic ring for `loft` along +Z. Point `s` lies at `(s + 0.5) / segments` of a turn from +X towards the top. */
export function sectionRing(section: Section, segments: number, centerX = 0): Point[] {
  const { top, bottom, halfWidth } = section;
  return Array.from({ length: segments }, (_, s) => {
    const angle = ((s + 0.5) / segments) * Math.PI * 2;
    const up = Math.sin(angle) / 2;
    return [
      centerX + Math.cos(angle) * halfWidth,
      (top[0] + bottom[0]) / 2 + up * (top[0] - bottom[0]),
      (top[1] + bottom[1]) / 2 + up * (top[1] - bottom[1]),
    ];
  });
}

/** Horizontal circle for `loft` along +Y, moved back by `back`. */
export function levelRing(y: number, radius: number, back: number, segments: number): Point[] {
  return Array.from({ length: segments }, (_, s) => {
    const angle = ((s + 0.5) / segments) * Math.PI * 2;
    return [Math.cos(angle) * radius, y, back - Math.sin(angle) * radius];
  });
}

/** Height of the middle of a facet on a `sectionRing`: 1 = top, -1 = bottom. */
export const facetHeight = (segment: number, segments: number) => Math.sin(((segment + 1) / segments) * Math.PI * 2);

export interface Feather {
  root: Point;
  /** Direction in the XZ plane: 0 = +Z (back), a quarter turn = +X. */
  angle: number;
  length: number;
  width: number;
  /** Height difference between the edges, as a fraction of the width, so that neighbours overlap like shingles. */
  tilt?: number;
  /** How far the tip hangs below the root, as a fraction of the length. */
  droop?: number;
  /** Half-width along the feather as [position, fraction of the half-width]; the point follows the last one. */
  outline?: readonly (readonly [number, number])[];
  /** `side` is 1 for the edge at the larger angle and -1 for the other. */
  top: (along: number, side: number) => THREE.Color;
  /** Left out for feathers that are never seen from below. */
  bottom?: (along: number) => THREE.Color;
}

const POINTED = [[0, 0.7], [0.5, 1], [0.84, 0.72]] as const;

/** One feather with a raised shaft and a point at the end. */
export function addFeather(builder: FacetBuilder, feather: Feather): void {
  const { root, angle, length, width, tilt = 0, droop = 0, outline = POINTED, top, bottom } = feather;
  const sin = Math.sin(angle);
  const cos = Math.cos(angle);
  const at = (along: number, side: number, lift: number): Point => {
    const across = (side * width) / 2;
    return [
      root[0] + sin * along * length + cos * across,
      root[1] + lift * width + side * tilt * width - droop * length * along * along,
      root[2] + cos * along * length - sin * across,
    ];
  };
  const tip = at(1, 0, 0);
  outline.forEach(([along, half], i) => {
    const left = at(along, -half, 0);
    const shaft = at(along, 0, 0.1);
    const right = at(along, half, 0);
    const next = outline[i + 1];
    const middle = (along + (next?.[0] ?? 1)) / 2;
    if (next) {
      const nextLeft = at(next[0], -next[1], 0);
      const nextShaft = at(next[0], 0, 0.1);
      const nextRight = at(next[0], next[1], 0);
      builder.quad(left, nextLeft, nextShaft, shaft, top(middle, -1));
      builder.quad(shaft, nextShaft, nextRight, right, top(middle, 1));
      if (bottom) builder.quad(left, right, nextRight, nextLeft, bottom(middle));
    } else {
      builder.triangle(left, tip, shaft, top(middle, -1));
      builder.triangle(shaft, tip, right, top(middle, 1));
      if (bottom) builder.triangle(left, right, tip, bottom(middle));
    }
  });
}
