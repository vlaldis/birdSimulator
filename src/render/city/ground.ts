import * as THREE from 'three';
import type { Building } from '../../sim/city';
import { PAVEMENT, STREET, ZEBRA_LENGTH, ZEBRA_START } from '../../sim/streets';
import { noise } from './style';

const CORNER_RADIUS = 2;
const CORNER_SEGMENTS = 4;
const KERB = 0.2;

const TILE_SIZE = 150;

const MEADOW_SIZE = 1600;
const MEADOW_CELL = 25;
const MEADOW_COLORS = [0x93b857, 0x9bbe5a, 0x8db254, 0xa2c35f, 0x97bb58];
const ASPHALT = 0x96938f;
const PAVING = 0xe2d3bc;
const KERB_COLOR = 0xf3eadb;
const PAINT = 0xfaf6ea;
const GUTTER = 0x827f7c;
const IRON = 0x5d5f66;

/** Distance from the middle of a crossing along a street. */
const STOP_LINE = 9.2;
const STRIPE = 0.5;
const DASH = 1.8;

/** An outline on the ground: x and z, counter-clockwise seen from above. */
type Outline = readonly (readonly [x: number, z: number])[];

/** Collects flat coloured shapes on y = 0 into one mesh. */
class Flat {
  private readonly positions: number[] = [];
  private readonly colors: number[] = [];

  triangle(a: Outline[number], b: Outline[number], c: Outline[number], color: THREE.Color): void {
    for (const [x, z] of [a, b, c]) {
      this.positions.push(x, 0, z);
      this.colors.push(color.r, color.g, color.b);
    }
  }

  /** A convex shape. */
  fill(outline: Outline, color: THREE.Color): void {
    for (let i = 2; i < outline.length; i++) this.triangle(outline[0]!, outline[i - 1]!, outline[i]!, color);
  }

  rect(x: number, z: number, width: number, depth: number, color: THREE.Color): void {
    this.fill(rectangle(x, z, width, depth), color);
  }

  /** The strip between two outlines with the same number of points. */
  strip(outer: Outline, inner: Outline, color: THREE.Color): void {
    outer.forEach((point, i) => {
      const next = (i + 1) % outer.length;
      this.triangle(point, outer[next]!, inner[next]!, color);
      this.triangle(point, inner[next]!, inner[i]!, color);
    });
  }

  /** `layer` orders coplanar meshes: a higher one covers a lower one. Texture coordinates are metres. */
  mesh(layer: number, map: THREE.Texture | null): THREE.Mesh {
    const count = this.positions.length / 3;
    const normals = new Float32Array(count * 3);
    const uvs = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      normals[i * 3 + 1] = 1;
      uvs[i * 2] = this.positions[i * 3]!;
      uvs[i * 2 + 1] = this.positions[i * 3 + 2]!;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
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
class Tiles {
  private readonly tiles = new Map<string, Flat>();

  at(x: number, z: number): Flat {
    const key = `${Math.floor(x / TILE_SIZE)},${Math.floor(z / TILE_SIZE)}`;
    let tile = this.tiles.get(key);
    if (!tile) this.tiles.set(key, (tile = new Flat()));
    return tile;
  }

  meshes(layer: number): THREE.Mesh[] {
    return [...this.tiles.values()].map((tile) => tile.mesh(layer, null));
  }
}

const rectangle = (x: number, z: number, width: number, depth: number): Outline => [
  [x - width / 2, z - depth / 2],
  [x - width / 2, z + depth / 2],
  [x + width / 2, z + depth / 2],
  [x + width / 2, z - depth / 2],
];

function roundedRectangle(x: number, z: number, width: number, depth: number, radius: number): Outline {
  const corners = [
    [-1, -1],
    [-1, 1],
    [1, 1],
    [1, -1],
  ] as const;
  return corners.flatMap(([sideX, sideZ], corner) =>
    Array.from({ length: CORNER_SEGMENTS + 1 }, (_, i): [number, number] => {
      const angle = ((corner + i / CORNER_SEGMENTS) * Math.PI) / 2;
      // Starts towards -Z and turns through -X, +Z and +X.
      return [
        x + sideX * (width / 2 - radius) - Math.sin(angle) * radius,
        z + sideZ * (depth / 2 - radius) - Math.cos(angle) * radius,
      ];
    }),
  );
}

/** A grey tile that multiplies the colour of the mesh. `shade` gets pixels and returns brightness in [0, 1]. */
function createTexture(pixels: number, metres: number, shade: (x: number, y: number) => number): THREE.Texture {
  const data = new Uint8Array(pixels * pixels * 4);
  for (let y = 0; y < pixels; y++) {
    for (let x = 0; x < pixels; x++) data.fill(Math.round(shade(x, y) * 255), (y * pixels + x) * 4, (y * pixels + x) * 4 + 4);
  }
  const texture = new THREE.DataTexture(data, pixels, pixels);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.setScalar(1 / metres);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/** Slabs of 0.5 m in slightly different greys with a dark joint between them. */
function createPavingTexture(): THREE.Texture {
  const slab = 64;
  return createTexture(slab * 4, 2, (x, y) => {
    if (x % slab < 2 || y % slab < 2) return 0.72;
    return 0.9 + 0.1 * noise(Math.floor(x / slab) + 11, Math.floor(y / slab) + 5);
  });
}

function createAsphaltTexture(): THREE.Texture {
  return createTexture(256, 4, (x, y) => 0.92 + 0.08 * noise(x + 3, y + 7));
}

/** Middles of the streets along one axis, including those around the edge of the grid. */
function streetsBetween(blocks: readonly (readonly [centre: number, size: number])[], street: number): number[] {
  const edges = [...new Map(blocks)].sort(([a], [b]) => a - b);
  const [first, size] = edges[0]!;
  return [first - (size + street) / 2, ...edges.map(([centre, length]) => centre + (length + street) / 2)];
}

/** Meadow, streets and pavements under a regular grid of buildings. Everything lies flush at y = 0. */
export function createGround(buildings: readonly Building[], street = STREET): THREE.Object3D {
  const streetsX = streetsBetween(buildings.map(({ x, width }) => [x, width] as const), street);
  const streetsZ = streetsBetween(buildings.map(({ z, depth }) => [z, depth] as const), street);
  const road = street - 2 * PAVEMENT;
  const [west, east] = [streetsX[0]!, streetsX.at(-1)!];
  const [north, south] = [streetsZ[0]!, streetsZ.at(-1)!];
  const [middleX, middleZ] = [(west + east) / 2, (north + south) / 2];
  /** Outline around the whole city, at a distance from the middle of the outer streets. */
  const around = (distance: number) =>
    rectangle(middleX, middleZ, east - west + 2 * distance, south - north + 2 * distance);

  const asphalt = new Flat();
  asphalt.fill(around(street / 2), new THREE.Color(ASPHALT));

  const paving = new Flat();
  const details = new Tiles();
  const pavingColor = new THREE.Color(PAVING);
  const kerbColor = new THREE.Color(KERB_COLOR);
  const gutterColor = new THREE.Color(GUTTER);
  for (const { x, z, width, depth } of buildings) {
    const grown = (by: number) =>
      roundedRectangle(x, z, width + 2 * (PAVEMENT + by), depth + 2 * (PAVEMENT + by), CORNER_RADIUS + by);
    paving.fill(grown(-KERB), pavingColor);
    const tile = details.at(x, z);
    tile.strip(grown(0), grown(-KERB), kerbColor);
    tile.strip(grown(KERB), grown(0), gutterColor);
  }
  paving.strip(around(street / 2), around(road / 2 + KERB), pavingColor);
  const edge = new Flat();
  edge.strip(around(road / 2 + KERB), around(road / 2), kerbColor);
  edge.strip(around(road / 2), around(road / 2 - KERB), gutterColor);

  addRoadMarkings(details, streetsX, streetsZ, road);

  const ground = new THREE.Group();
  ground.add(
    createMeadow().mesh(0, null),
    asphalt.mesh(1, createAsphaltTexture()),
    paving.mesh(2, createPavingTexture()),
    edge.mesh(3, null),
    ...details.meshes(3),
  );
  return ground;
}

function addRoadMarkings(tiles: Tiles, streetsX: readonly number[], streetsZ: readonly number[], road: number): void {
  const paint = new THREE.Color(PAINT);
  const iron = new THREE.Color(IRON);
  const markStreet = (along: 'x' | 'z', across: number, stops: readonly number[], index: number) => {
    /** A rectangle given along and across the street. */
    const mark = (at: number, offset: number, length: number, width: number, color: THREE.Color) =>
      along === 'x'
        ? tiles.at(at, across).rect(at, across + offset, length, width, color)
        : tiles.at(across, at).rect(across + offset, at, width, length, color);

    for (let i = 1; i < stops.length; i++) {
      const from = stops[i - 1]!;
      const to = stops[i]!;
      const ends = [
        [from, 1, i - 1],
        [to, -1, i],
      ] as const;
      for (const [crossing, direction, number] of ends) {
        // Traffic drives on the right and stops before the crossing.
        const lane = (along === 'x' ? -direction : direction) * (road / 4);
        mark(crossing + direction * STOP_LINE, lane, 0.35, road / 2 - 0.5, paint);
        if ((number + index) % 2) continue;
        const middle = crossing + direction * (ZEBRA_START + ZEBRA_LENGTH / 2);
        for (let offset = STRIPE - road / 2 + 0.25; offset < road / 2 - 0.4; offset += 2 * STRIPE) {
          mark(middle, offset, ZEBRA_LENGTH, STRIPE, paint);
        }
      }

      const free = to - from - 2 * STOP_LINE;
      const dashes = Math.floor((free + DASH) / (2 * DASH));
      const start = (from + to) / 2 - (dashes - 1) * DASH;
      for (let dash = 0; dash < dashes; dash++) mark(start + dash * 2 * DASH, 0, DASH, 0.14, paint);

      const cover = (from + to) / 2 + (noise(i, index) - 0.5) * free * 0.7;
      const [x, z] = along === 'x' ? [cover, across + road / 4] : [across + road / 4, cover];
      tiles.at(x, z).fill(roundedRectangle(x, z, 0.7, 0.7, 0.35), iron);
    }
  };
  streetsZ.forEach((z, i) => markStreet('x', z, streetsX, i));
  streetsX.forEach((x, i) => markStreet('z', x, streetsZ, i));
}

/** Irregular triangles in several greens. */
function createMeadow(): Flat {
  const flat = new Flat();
  const colors = MEADOW_COLORS.map((color) => new THREE.Color(color));
  const cells = MEADOW_SIZE / MEADOW_CELL;
  const point = (column: number, row: number): [number, number] => [
    (column - cells / 2 + (noise(column, row) - 0.5) * 0.7) * MEADOW_CELL,
    (row - cells / 2 + (noise(row + 500, column) - 0.5) * 0.7) * MEADOW_CELL,
  ];
  for (let row = 0; row < cells; row++) {
    for (let column = 0; column < cells; column++) {
      const [a, b, c, d] = [point(column, row), point(column, row + 1), point(column + 1, row + 1), point(column + 1, row)];
      const color = (half: number) => colors[Math.floor(noise(column * 2 + half, row + 900) * colors.length)]!;
      flat.triangle(a, b, c, color(0));
      flat.triangle(a, c, d, color(1));
    }
  }
  return flat;
}
