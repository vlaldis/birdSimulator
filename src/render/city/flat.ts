import * as THREE from 'three';
import type { Outline } from './outline';

/** A third of the city, which the tiles are centred on: the fewest that are drawn when looking along a street. */
const TILE_SIZE = 150;

type Point = readonly [x: number, y: number, z: number];

const edge = new THREE.Vector3();
const normal = new THREE.Vector3();

/** Collects flat coloured shapes into one mesh, most of them on y = 0. */
export class Flat {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly colors: number[] = [];

  /** On y = 0. */
  triangle(a: Outline[number], b: Outline[number], c: Outline[number], color: THREE.Color): void {
    for (const [x, z] of [a, b, c]) this.add(x, 0, z, 0, 1, 0, color);
  }

  /** A convex shape on y = 0. */
  fill(outline: Outline, color: THREE.Color): void {
    for (let i = 2; i < outline.length; i++) this.triangle(outline[0]!, outline[i - 1]!, outline[i]!, color);
  }

  /** Any shape on y = 0 with holes in it. */
  fillAround(outline: Outline, holes: readonly Outline[], color: THREE.Color): void {
    const points = [outline, ...holes].flat();
    const [contour, ...gaps] = [outline, ...holes].map((loop) => loop.map(([x, z]) => new THREE.Vector2(x, z)));
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(contour!, gaps) as [number, number, number][]) {
      const [p, q, r] = [points[a]!, points[b]!, points[c]!];
      const isUp = (q[1] - p[1]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[1] - p[1]) > 0;
      this.triangle(p, isUp ? q : r, isUp ? r : q, color);
    }
  }

  /** The strip between two outlines with the same number of points. */
  strip(outer: Outline, inner: Outline, color: THREE.Color): void {
    outer.forEach((point, i) => {
      const next = (i + 1) % outer.length;
      this.triangle(point, outer[next]!, inner[next]!, color);
      this.triangle(point, inner[next]!, inner[i]!, color);
    });
  }

  /** Four corners anywhere, counter-clockwise seen from the front. `top` is the colour of the last two. */
  face(a: Point, b: Point, c: Point, d: Point, color: THREE.Color, top = color): void {
    normal.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    normal.cross(edge.set(c[0] - a[0], c[1] - a[1], c[2] - a[2])).normalize();
    for (const [[x, y, z], paint] of [[a, color], [b, color], [c, top], [a, color], [c, top], [d, top]] as const) {
      this.add(x, y, z, normal.x, normal.y, normal.z, paint);
    }
  }

  private add(x: number, y: number, z: number, nx: number, ny: number, nz: number, { r, g, b }: THREE.Color): void {
    this.positions.push(x, y, z);
    this.normals.push(nx, ny, nz);
    this.colors.push(r, g, b);
  }

  /** `layer` orders coplanar meshes: a higher one covers a lower one. Texture coordinates are metres. */
  mesh(layer: number, map: THREE.Texture | null): THREE.Mesh {
    const count = this.positions.length / 3;
    const uvs = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      uvs[i * 2] = this.positions[i * 3]!;
      uvs[i * 2 + 1] = this.positions[i * 3 + 2]!;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    const material = new THREE.MeshLambertMaterial({
      vertexColors: true,
      map,
      // The layers lie in the same plane; a real gap would flicker in the distance.
      polygonOffset: true,
      polygonOffsetFactor: -layer,
      polygonOffsetUnits: -layer * 4,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    // After the buildings, which hide much of the ground.
    mesh.renderOrder = 1 + layer;
    return mesh;
  }
}

/** Splits small shapes by place, so that those behind the camera are not drawn. */
export class Tiles {
  private readonly tiles = new Map<string, Flat>();

  at(x: number, z: number): Flat {
    const key = `${Math.round(x / TILE_SIZE)},${Math.round(z / TILE_SIZE)}`;
    let tile = this.tiles.get(key);
    if (!tile) this.tiles.set(key, (tile = new Flat()));
    return tile;
  }

  meshes(layer: number): THREE.Mesh[] {
    return [...this.tiles.values()].map((tile) => tile.mesh(layer, null));
  }
}
