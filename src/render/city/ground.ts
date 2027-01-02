import * as THREE from 'three';
import type { Building } from '../../sim/city';
import type { River } from '../../sim/river';
import { PAVEMENT, STREET, ZEBRA_LENGTH, ZEBRA_START } from '../../sim/streets';
import { addBridges, addEmbankments, COPING_WIDTH } from './embankments';
import { Flat, Tiles } from './flat';
import { contains, grownOutline, outlinesOf, rectangle, withoutArea, type Area, type Outline } from './outline';
import { noise } from './style';

const CORNER_RADIUS = 2;
const KERB = 0.2;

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
function streetsBetween(blocks: readonly (readonly [centre: number, size: number])[]): number[] {
  const edges = [...new Map(blocks)].sort(([a], [b]) => a - b);
  const [first, size] = edges[0]!;
  return [first - (size + STREET) / 2, ...edges.map(([centre, length]) => centre + (length + STREET) / 2)];
}

/**
 * Meadow, streets and pavements under a regular grid of buildings, all flush at y = 0. With a river, which takes the
 * place of some blocks, also its embankments and bridges.
 */
export function createGround(buildings: readonly Building[], river?: River): THREE.Object3D {
  const blocks: readonly Area[] = [...buildings, ...(river?.cells ?? [])];
  const streetsX = streetsBetween(blocks.map(({ x, width }) => [x, width] as const));
  const streetsZ = streetsBetween(blocks.map(({ z, depth }) => [z, depth] as const));
  const road = STREET - 2 * PAVEMENT;
  const [west, east] = [streetsX[0]!, streetsX.at(-1)!];
  const [north, south] = [streetsZ[0]!, streetsZ.at(-1)!];
  /** The whole city, up to a distance from the middle of the outer streets. */
  const city = (distance: number): Area => ({
    x: (west + east) / 2,
    z: (north + south) / 2,
    width: east - west + 2 * distance,
    depth: south - north + 2 * distance,
  });
  const around = (distance: number) => rectangle(city(distance));

  /** Where the ground is open. The bay lies outside the city. */
  const [inCity, outside]: [Area[], Area[]] = [[], []];
  for (const area of river?.water ?? []) (contains(city(STREET / 2), area.x, area.z) ? inCity : outside).push(area);
  const openings = outlinesOf(inCity, river?.bridges.map(({ deck }) => deck));

  const asphalt = new Flat();
  asphalt.fillAround(around(STREET / 2), openings, new THREE.Color(ASPHALT));

  const paving = new Flat();
  const details = new Tiles();
  const pavingColor = new THREE.Color(PAVING);
  const kerbColor = new THREE.Color(KERB_COLOR);
  const gutterColor = new THREE.Color(GUTTER);
  /** The kerb around a pavement, whose outline is given at a distance from its edge. */
  const addKerb = (outline: (by: number) => Outline) => {
    const [outer, edge, inner] = [outline(KERB), outline(0), outline(-KERB)];
    edge.forEach(([x, z], i) => {
      const next = (i + 1) % edge.length;
      const between = (from: Outline, to: Outline) => [from[i]!, from[next]!, to[next]!, to[i]!];
      const tile = details.at((x + edge[next]![0]) / 2, (z + edge[next]![1]) / 2);
      tile.fill(between(edge, inner), kerbColor);
      tile.fill(between(outer, edge), gutterColor);
    });
  };
  for (const building of buildings) {
    const grown = (by: number) => grownOutline(rectangle(building), PAVEMENT + by, CORNER_RADIUS + by);
    paving.fill(grown(-KERB), pavingColor);
    addKerb(grown);
  }
  for (const opening of openings) {
    const grown = (by: number) => grownOutline(opening, PAVEMENT + by, CORNER_RADIUS + by, CORNER_RADIUS - by);
    paving.fillAround(grown(-KERB), [opening], pavingColor);
    addKerb(grown);
  }
  paving.strip(around(STREET / 2), around(road / 2 + KERB), pavingColor);
  addCityEdge(details, city, road / 2, { x: streetsX, z: streetsZ }, kerbColor, gutterColor);

  const isOpen = (x: number, z: number) =>
    inCity.some((area) => contains(area, x, z)) && !river?.bridges.some(({ deck }) => contains(deck, x, z));
  addRoadMarkings(details, streetsX, streetsZ, road, isOpen);

  // The asphalt hides where it ends. It is not there under the water, and not where the coping around the bay lies.
  const shores = outside.map((area) => ({ ...area, width: area.width + 2 * COPING_WIDTH, depth: area.depth + 2 * COPING_WIDTH }));
  const meadow = createMeadow([...(river ? [city(STREET / 2 - 1)] : []), ...shores]);
  if (river) {
    const isInCity = (x: number, z: number) => contains(city(STREET / 2 + 0.01), x, z);
    addEmbankments(river, (x, z) => (isInCity(x, z) ? details.at(x, z) : meadow));
    addBridges(river, details);
  }

  const ground = new THREE.Group();
  ground.add(
    meadow.mesh(0, null),
    asphalt.mesh(1, createAsphaltTexture()),
    paving.mesh(2, createPavingTexture()),
    ...details.meshes(3),
  );
  return ground;
}

/** The kerb on the outer side of the streets around the city, in one piece per block so that each belongs to a tile. */
function addCityEdge(
  tiles: Tiles,
  city: (distance: number) => Area,
  halfRoad: number,
  streets: { readonly x: readonly number[]; readonly z: readonly number[] },
  kerb: THREE.Color,
  gutter: THREE.Color,
): void {
  const middle = city(0);
  for (const axis of ['x', 'z'] as const) {
    const stops = streets[axis];
    for (const side of [-1, 1]) {
      for (let i = 1; i < stops.length; i++) {
        /** The corners of the city are cut diagonally. */
        const at = (stop: number, distance: number): Outline[number] => {
          const along = stops[stop]! + (stop === 0 ? -distance : stop === stops.length - 1 ? distance : 0);
          return axis === 'x'
            ? [along, middle.z + side * (middle.depth / 2 + distance)]
            : [middle.x + side * (middle.width / 2 + distance), along];
        };
        const strip = (inner: number, outer: number): Outline => {
          const piece = [at(i - 1, inner), at(i - 1, outer), at(i, outer), at(i, inner)];
          return (axis === 'x') === side > 0 ? piece : piece.reverse();
        };
        const [x, z] = at(i, 0);
        const tile = axis === 'x' ? tiles.at(x - 1, z) : tiles.at(x, z - 1);
        tile.fill(strip(halfRoad, halfRoad + KERB), kerb);
        tile.fill(strip(halfRoad - KERB, halfRoad), gutter);
      }
    }
  }
}

/** `isOpen` tells where a street is interrupted by water. */
function addRoadMarkings(
  tiles: Tiles,
  streetsX: readonly number[],
  streetsZ: readonly number[],
  road: number,
  isOpen: (x: number, z: number) => boolean,
): void {
  const paint = new THREE.Color(PAINT);
  const iron = new THREE.Color(IRON);
  const markStreet = (along: 'x' | 'z', across: number, stops: readonly number[], index: number) => {
    /** A rectangle given along and across the street. */
    const mark = (at: number, offset: number, length: number, width: number, color: THREE.Color) =>
      along === 'x'
        ? tiles.at(at, across).fill(rectangle({ x: at, z: across + offset, width: length, depth: width }), color)
        : tiles.at(across, at).fill(rectangle({ x: across + offset, z: at, width, depth: length }), color);

    for (let i = 1; i < stops.length; i++) {
      const from = stops[i - 1]!;
      const to = stops[i]!;
      if (along === 'x' ? isOpen((from + to) / 2, across) : isOpen(across, (from + to) / 2)) continue;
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
      tiles.at(x, z).fill(grownOutline(rectangle({ x, z, width: 0.7, depth: 0.7 }), 0, 0.35), iron);
    }
  };
  streetsZ.forEach((z, i) => markStreet('x', z, streetsX, i));
  streetsX.forEach((x, i) => markStreet('z', x, streetsZ, i));
}

/** Irregular triangles in several greens, with gaps in them. */
function createMeadow(gaps: readonly Area[]): Flat {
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
      [[a, b, c], [a, c, d]].forEach((triangle, half) => {
        let parts: Outline[] = [triangle];
        for (const gap of gaps) parts = parts.flatMap((part) => withoutArea(part, gap));
        for (const part of parts) flat.fill(part, color(half));
      });
    }
  }
  return flat;
}
