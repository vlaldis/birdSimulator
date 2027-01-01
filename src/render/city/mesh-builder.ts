import * as THREE from 'three';

export type Point = readonly [x: number, y: number, z: number];
export type Rect = readonly [left: number, bottom: number, right: number, top: number];

/** The directions a wall can face, counter-clockwise seen from below, in the order used by the building designs. */
export const SIDES = [
  { axis: 'z', direction: -1, angle: Math.PI },
  { axis: 'x', direction: 1, angle: Math.PI / 2 },
  { axis: 'z', direction: 1, angle: 0 },
  { axis: 'x', direction: -1, angle: -Math.PI / 2 },
] as const;

/** A mesh that draws only the directions the camera can see. */
export interface SidedGeometry {
  readonly geometry: THREE.BufferGeometry;
  update(camera: THREE.Vector3, withFine?: boolean): void;
}

/** Which colour of the building multiplies the colour of a vertex. */
export const TINT = { none: 0, wall: 1, accent: 2, glass: 3 } as const;
export type Tint = (typeof TINT)[keyof typeof TINT];

/** When to draw a quad: `plain` only from afar, `coarse` except from afar, `fine` only from close up. In index order. */
const DETAILS = ['plain', 'always', 'coarse', 'fine'] as const;
type Detail = (typeof DETAILS)[number];

/** Parts of an index, as [start, count]. */
export interface DetailRanges {
  readonly plain: readonly [number, number];
  readonly coarse: readonly [number, number];
  readonly full: readonly [number, number];
}

/** Steps per metre of the height stored with foliage, which may grow up to 0.6 m. */
export const FOLIAGE_STEPS = 400;

/** What `TINT.glass` fades to where curtains are drawn. */
export const CURTAIN = new THREE.Color(0xf1dfba);

/** Colours of one placed part. `curtain` is 0 for plain glass and 1 for drawn curtains. */
export interface Paint {
  readonly wall: THREE.Color;
  readonly accent: THREE.Color;
  readonly curtain: number;
}

/** Brightness of the four sides of a frame: bottom, right, top, left. */
type Shading = readonly [number, number, number, number];
const EVEN: Shading = [1, 1, 1, 1];
/** Painted shade in a recess, because the shadow map is too coarse for it. */
export const RECESS: Shading = [0.95, 0.72, 0.5, 0.72];

const position = new THREE.Vector3();
const normal = new THREE.Vector3();
const edge = new THREE.Vector3();
const normalMatrix = new THREE.Matrix3();

/**
 * Collects flat four-cornered faces. Facades are drawn in the frame of a wall: X to the right seen from outside,
 * Y up, Z out of the wall, which lies at z = 0.
 */
export class MeshBuilder {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly colors: number[] = [];
  private readonly tints: number[] = [];
  /** Per quad. */
  private readonly details: Detail[] = [];
  private detail: Detail = 'coarse';
  /** Per vertex: 0, or for foliage 1 plus its height above the ground in steps of `1 / FOLIAGE_STEPS` metres. */
  private readonly foliage: number[] = [];
  private foliageGround: number | null = null;

  get vertices(): number {
    return this.tints.length;
  }

  /** Marks everything that `draw` adds as fine detail, drawn only from close up. */
  asFine(draw: () => void): void {
    this.as('fine', draw);
  }

  /** Marks everything that `draw` adds as a stand-in from afar for what is not marked. */
  asPlain(draw: () => void): void {
    this.as('plain', draw);
  }

  /** Marks everything that `draw` adds as visible from afar too. */
  asLasting(draw: () => void): void {
    this.as('always', draw);
  }

  private as(detail: Detail, draw: () => void): void {
    const before = this.detail;
    this.detail = detail;
    draw();
    this.detail = before;
  }

  /** Marks everything that `draw` adds as foliage growing at this height, see `createFoliageMaterial`. */
  asFoliage(ground: number, draw: () => void): void {
    this.foliageGround = ground;
    draw();
    this.foliageGround = null;
  }

  /** Corners counter-clockwise seen from the front. `top` is the colour of the last two corners. */
  quad(a: Point, b: Point, c: Point, d: Point, color: THREE.Color, tint: Tint = TINT.none, top = color): void {
    normal.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    normal.cross(edge.set(c[0] - a[0], c[1] - a[1], c[2] - a[2])).normalize();
    this.details.push(this.detail);
    [a, b, c, d].forEach((point, corner) => {
      const { r, g, b: blue } = corner < 2 ? color : top;
      this.positions.push(...point);
      this.normals.push(normal.x, normal.y, normal.z);
      this.colors.push(r, g, blue);
      this.tints.push(tint);
      this.foliage.push(this.foliageGround === null ? 0 : 1 + Math.round((point[1] - this.foliageGround) * FOLIAGE_STEPS));
    });
  }

  /** An upright rectangle facing out of the wall. */
  panel([left, bottom, right, top]: Rect, z: number, color: THREE.Color, tint: Tint = TINT.none, topColor = color): void {
    this.quad([left, bottom, z], [right, bottom, z], [right, top, z], [left, top, z], color, tint, topColor);
  }

  /** Joins two rectangles with four faces: a flat frame when `z` is equal, the sides of a recess or a block otherwise. */
  frame(outer: Rect, z: number, inner: Rect, innerZ: number, color: THREE.Color, tint: Tint = TINT.none, shading = EVEN): void {
    const corners = ([left, bottom, right, top]: Rect, depth: number): Point[] => [
      [left, bottom, depth],
      [right, bottom, depth],
      [right, top, depth],
      [left, top, depth],
    ];
    const from = corners(outer, z);
    const to = corners(inner, innerZ);
    for (let side = 0; side < 4; side++) {
      const next = (side + 1) % 4;
      this.quad(from[side]!, from[next]!, to[next]!, to[side]!, shade(color, shading[side]!), tint);
    }
  }

  /** A block on a wall, open at the back. */
  block(rect: Rect, back: number, front: number, color: THREE.Color, tint: Tint = TINT.none): void {
    this.panel(rect, front, color, tint);
    this.asFine(() => this.frame(rect, back, rect, front, color, tint));
  }

  /** An upright box in world directions, without a bottom. `isOpen` leaves out the top where something covers it. */
  box(from: Point, to: Point, color: THREE.Color, tint: Tint = TINT.none, isOpen = false): void {
    const [x0, y0, z0] = from;
    const [x1, y1, z1] = to;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color, tint);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color, tint);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color, tint);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color, tint);
    if (!isOpen) this.floor(x0, z0, x1, z1, y1, color, tint);
  }

  /** A level rectangle facing up. */
  floor(x0: number, z0: number, x1: number, z1: number, y: number, color: THREE.Color, tint: Tint = TINT.none): void {
    this.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], color, tint);
  }

  /** A level rectangle facing down. */
  underside(x0: number, z0: number, x1: number, z1: number, y: number, color: THREE.Color): void {
    this.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], color);
  }

  /** An upright prism or cone around (x, z); a top radius of 0 makes a point. `topColor` null leaves the top open. */
  round(
    [x, bottom, z]: Point,
    top: number,
    radius: number,
    topRadius: number,
    sides: number,
    color: THREE.Color,
    topColor: THREE.Color | null = color,
  ): void {
    const at = (side: number, distance: number, y: number): Point => {
      const angle = (side / sides) * Math.PI * 2;
      return [x + Math.sin(angle) * distance, y, z + Math.cos(angle) * distance];
    };
    for (let i = 0; i < sides; i++) {
      this.quad(at(i, radius, bottom), at(i + 1, radius, bottom), at(i + 1, topRadius, top), at(i, topRadius, top), color);
      if (topRadius > 0 && topColor) this.quad([x, top, z], at(i, topRadius, top), at(i + 1, topRadius, top), [x, top, z], topColor);
    }
  }

  /** Adds a placed copy of another shape in its final colours. */
  add(part: MeshBuilder, matrix: THREE.Matrix4, paint: Paint): void {
    normalMatrix.getNormalMatrix(matrix);
    this.details.push(...part.details);
    this.foliage.push(...part.foliage);
    for (let i = 0; i < part.tints.length; i++) {
      position.fromArray(part.positions, i * 3).applyMatrix4(matrix);
      normal.fromArray(part.normals, i * 3).applyMatrix3(normalMatrix).normalize();
      this.positions.push(position.x, position.y, position.z);
      this.normals.push(normal.x, normal.y, normal.z);
      const color = new THREE.Color().fromArray(part.colors, i * 3);
      const tint = part.tints[i];
      if (tint === TINT.wall) color.multiply(paint.wall);
      if (tint === TINT.accent) color.multiply(paint.accent);
      if (tint === TINT.glass) color.lerp(CURTAIN, paint.curtain);
      this.colors.push(color.r, color.g, color.b);
      this.tints.push(TINT.none);
    }
  }

  /** The triangles of one quad; corners that fall together leave only one. */
  private addTriangles(quad: number, index: number[]): void {
    const corner = quad * 4;
    const same = (a: number, b: number) =>
      [0, 1, 2].every((axis) => this.positions[(corner + a) * 3 + axis] === this.positions[(corner + b) * 3 + axis]);
    index.push(corner, corner + 1, corner + 2);
    if (!same(2, 3) && !same(3, 0)) index.push(corner, corner + 2, corner + 3);
  }

  /** `userData.ranges` holds the parts of the index for the levels of detail. */
  build(): THREE.BufferGeometry {
    const index: number[] = [];
    const ends = DETAILS.map((detail) => {
      this.details.forEach((of, quad) => {
        if (of === detail) this.addTriangles(quad, index);
      });
      return index.length;
    });
    const [plain, always, coarse, fine] = ends as [number, number, number, number];
    const ranges: DetailRanges = {
      // Without a stand-in the part itself stays.
      plain: plain > 0 ? [0, always] : [0, coarse],
      coarse: [plain, coarse - plain],
      full: [plain, fine - plain],
    };
    const geometry = this.buildVertices(index);
    geometry.setDrawRange(...ranges.full);
    geometry.userData['ranges'] = ranges;
    return geometry;
  }

  /**
   * Sorts the faces by direction, so that those facing away from the camera can be left out. Without fine
   * detail its stand-ins are drawn instead.
   */
  buildSided(): SidedGeometry {
    const index: number[] = [];
    const all = this.sortByDirection(index, (detail) => detail !== 'plain');
    const coarse = this.details.includes('fine') ? this.sortByDirection(index, (detail) => detail !== 'fine') : all;
    const geometry = this.buildVertices(index);
    return {
      geometry,
      update(camera, withFine = true) {
        const { start, base, block, sides, limits, levels } = withFine ? all : coarse;
        const facing = (side: number) => {
          const { axis, direction } = SIDES[side % 4]!;
          return camera[axis] * direction > limits[side % 4]!;
        };
        let first = 0;
        while (first < 4 && !(facing(first) && !facing(first + 3))) first++;
        // Either all sides are visible or none.
        if (first === 4) first = 0;
        // Above and between two houses only opposite sides can be visible. Then the block is drawn to its end.
        const areOpposite = facing(first) && facing(first + 2) && !facing(first + 1);
        let count = base;
        for (let i = 0; i < 4 && (areOpposite || facing(first + i)); i++) count += sides[(first + i) % 4]!;
        let skipped = 0;
        for (const { height, end } of levels) {
          if (height <= camera.y) break;
          skipped = end;
        }
        geometry.setDrawRange(start + first * block + skipped, count - skipped);
      },
    };
  }

  /** Appends four blocks to the index, one for every side to start with, and returns how to find the parts in them. */
  private sortByDirection(index: number[], isDrawn: (detail: Detail) => boolean) {
    const other: number[] = [];
    /** Triangles of the faces that look up, by height. */
    const floors = new Map<number, number[]>();
    const sides: number[][] = [[], [], [], []];
    const limits = [Infinity, Infinity, Infinity, Infinity];
    this.details.forEach((detail, quad) => {
      if (!isDrawn(detail)) return;
      const [x, y, z] = [0, 1, 2].map((axis) => this.normals[quad * 12 + axis]!) as [number, number, number];
      const side = [-z, x, z, -x].findIndex((along) => along > 0.999);
      if (side >= 0) {
        const { axis, direction } = SIDES[side]!;
        const plane = this.positions[quad * 12 + (axis === 'x' ? 0 : 2)]! * direction;
        limits[side] = Math.min(limits[side]!, plane);
        this.addTriangles(quad, sides[side]!);
      } else if (y > 0.999) {
        const height = this.positions[quad * 12 + 1]!;
        const floor = floors.get(height) ?? [];
        floors.set(height, floor);
        this.addTriangles(quad, floor);
      } else {
        this.addTriangles(quad, other);
      }
    });
    // The highest first, so that those above the camera can be skipped.
    const up: number[] = [];
    const levels = [...floors].sort(([a], [b]) => b - a).map(([height, floor]) => {
      for (const corner of floor) up.push(corner);
      return { height, end: up.length };
    });
    const base = [...up, ...other];
    const start = index.length;
    // The visible sides are nearly always next to each other, so one block for every first side covers them in one draw.
    for (let first = 0; first < 4; first++) {
      for (const list of [base, ...SIDES.map((_, i) => sides[(first + i) % 4]!)]) for (const corner of list) index.push(corner);
    }
    return { start, base: base.length, block: (index.length - start) / 4, sides: sides.map(({ length }) => length), limits, levels };
  }

  private buildVertices(index: readonly number[]): THREE.BufferGeometry {
    const count = this.tints.length;
    // Small types: a whole city of this is large.
    const normals = new Int8Array(count * 4);
    const colors = new Uint16Array(count * 4).fill(65535);
    for (let i = 0; i < count; i++) {
      for (let axis = 0; axis < 3; axis++) {
        normals[i * 4 + axis] = Math.round(this.normals[i * 3 + axis]! * 127);
        colors[i * 4 + axis] = Math.round(Math.min(this.colors[i * 3 + axis]!, 1) * 65535);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setIndex(new THREE.BufferAttribute(count < 65536 ? new Uint16Array(index) : new Uint32Array(index), 1));
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 4, true));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4, true));
    geometry.setAttribute('foliage', new THREE.BufferAttribute(new Uint8Array(this.foliage), 1));
    geometry.setAttribute('tint', new THREE.BufferAttribute(new Uint8Array(this.tints), 1));
    return geometry;
  }
}

export const shade = (color: THREE.Color, brightness: number) => color.clone().multiplyScalar(brightness);
