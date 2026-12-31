import * as THREE from 'three';

export type Point = readonly [x: number, y: number, z: number];
export type Rect = readonly [left: number, bottom: number, right: number, top: number];

/** Which colour of the building multiplies the colour of a vertex. */
export const TINT = { none: 0, wall: 1, accent: 2, glass: 3 } as const;
export type Tint = (typeof TINT)[keyof typeof TINT];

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

  get triangles(): number {
    return this.tints.length / 2;
  }

  /** Corners counter-clockwise seen from the front. `top` is the colour of the last two corners. */
  quad(a: Point, b: Point, c: Point, d: Point, color: THREE.Color, tint: Tint = TINT.none, top = color): void {
    normal.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    normal.cross(edge.set(c[0] - a[0], c[1] - a[1], c[2] - a[2])).normalize();
    [a, b, c, d].forEach((point, corner) => {
      const { r, g, b: blue } = corner < 2 ? color : top;
      this.positions.push(...point);
      this.normals.push(normal.x, normal.y, normal.z);
      this.colors.push(r, g, blue);
      this.tints.push(tint);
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
    this.frame(rect, back, rect, front, color, tint);
    this.panel(rect, front, color, tint);
  }

  /** A closed upright box in world directions, without a bottom. */
  box(from: Point, to: Point, color: THREE.Color, tint: Tint = TINT.none): void {
    const [x0, y0, z0] = from;
    const [x1, y1, z1] = to;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color, tint);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color, tint);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color, tint);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color, tint);
    this.floor(x0, z0, x1, z1, y1, color, tint);
  }

  /** A level rectangle facing up. */
  floor(x0: number, z0: number, x1: number, z1: number, y: number, color: THREE.Color, tint: Tint = TINT.none): void {
    this.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], color, tint);
  }

  /** An upright prism or cone around (x, z); a top radius of 0 makes a point. */
  round(
    [x, bottom, z]: Point,
    top: number,
    radius: number,
    topRadius: number,
    sides: number,
    color: THREE.Color,
    topColor = color,
  ): void {
    const at = (side: number, distance: number, y: number): Point => {
      const angle = (side / sides) * Math.PI * 2;
      return [x + Math.sin(angle) * distance, y, z + Math.cos(angle) * distance];
    };
    for (let i = 0; i < sides; i++) {
      this.quad(at(i, radius, bottom), at(i + 1, radius, bottom), at(i + 1, topRadius, top), at(i, topRadius, top), color);
      if (topRadius > 0) this.quad([x, top, z], at(i, topRadius, top), at(i + 1, topRadius, top), [x, top, z], topColor);
    }
  }

  /** Adds a placed copy of another shape in its final colours. */
  add(part: MeshBuilder, matrix: THREE.Matrix4, paint: Paint): void {
    normalMatrix.getNormalMatrix(matrix);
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

  build(): THREE.BufferGeometry {
    const count = this.tints.length;
    const index = new Uint32Array(this.triangles * 3);
    for (let quad = 0; quad < count / 4; quad++) {
      index.set([0, 1, 2, 0, 2, 3].map((corner) => quad * 4 + corner), quad * 6);
    }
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
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 4, true));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4, true));
    geometry.setAttribute('tint', new THREE.BufferAttribute(new Uint8Array(this.tints), 1));
    return geometry;
  }
}

export const shade = (color: THREE.Color, brightness: number) => color.clone().multiplyScalar(brightness);
