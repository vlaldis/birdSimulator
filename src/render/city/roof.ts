import { Color } from 'three';
import type { Building } from '../../sim/city';
import type { BuildingDesign } from '../../sim/city-design';
import { shade, type MeshBuilder } from './mesh-builder';
import { GLASS, TRIM } from './parts';
import { noise, pickBy, type RoofStyle } from './style';

const COPING = 0.45;
const CELLS = 15;
const BOARDS_PER_ROOF = 50;

const colors = (...values: number[]) => values.map((value) => new Color(value));
/** The first colour covers half of the fields; from afar the others are drawn over it. */
const SLABS = colors(0xd7c0a0, 0xe0cbac, 0xcdb594);
const BOARDS = colors(0xb98757, 0xc3915f, 0xaf7e50, 0xbd8b5c);
const GRASS = colors(0x8cb153, 0x96ba5a, 0x83a74d);
const LEAVES = colors(0x5f9a48, 0x74ab50, 0x4d8a4a);
const FLOWERS = colors(0xe8604c, 0xf3c23c, 0xf5efe6, 0xc56bb0);
/** The main colour of each roof, for buildings seen from afar. */
export const ROOF_COLORS: Readonly<Record<RoofStyle, Color>> = {
  terrace: SLABS[0]!,
  garden: GRASS[0]!,
  deck: new Color(0xb88656),
};

/** The light edge of the roof, flush with the floor, so that a walking bird can step off anywhere. */
export function addCoping(mesh: MeshBuilder, { x, z, width, depth, height }: Building): void {
  const [w, d] = [width / 2, depth / 2];
  mesh.floor(x - w, z - d, x + w, z - d + COPING, height, TRIM);
  mesh.floor(x - w, z + d - COPING, x + w, z + d, height, TRIM);
  mesh.floor(x - w, z - d + COPING, x - w + COPING, z + d - COPING, height, TRIM);
  mesh.floor(x + w - COPING, z - d + COPING, x + w, z + d - COPING, height, TRIM);
}

/** The same roof seen from afar. */
export function addPlainRoof(mesh: MeshBuilder, { x, z, width, depth, height }: Building, style: RoofStyle): void {
  const [w, d] = [width / 2 - COPING, depth / 2 - COPING];
  const color = ROOF_COLORS[style];
  if (style !== 'garden') {
    mesh.floor(x - w, z - d, x + w, z + d, height, color);
    return;
  }
  // Half the width of the two crossing paths.
  const [pathX, pathZ] = [w / CELLS, d / CELLS];
  for (const side of [-1, 1]) {
    const [west, east] = side < 0 ? [x - w, x - pathX] : [x + pathX, x + w];
    mesh.floor(west, z - d, east, z - pathZ, height, color);
    mesh.floor(west, z + pathZ, east, z + d, height, color);
    mesh.floor(west, z - pathZ, east, z + pathZ, height, SLABS[0]!);
  }
  mesh.floor(x - pathX, z - d, x + pathX, z + d, height, SLABS[0]!);
}

/** Long boards of three lengths each, with the gaps painted as darker strips. */
function addDeck(mesh: MeshBuilder, { x, z, width, depth, height }: Building, seed: number): void {
  const [w, d] = [width / 2 - COPING, depth / 2 - COPING];
  const board = (2 * d) / BOARDS_PER_ROOF;
  for (let i = 0; i < BOARDS_PER_ROOF; i++) {
    const from = z - d + i * board;
    const cuts = [-w, (noise(i, 1, seed) * 0.5 - 0.6) * w, (noise(i, 2, seed) * 0.5 + 0.1) * w, w];
    for (let part = 0; part < 3; part++) {
      const color = pickBy(BOARDS, noise(i, part + 3, seed));
      mesh.floor(x + cuts[part]!, from, x + cuts[part + 1]!, from + board - 0.025, height, color);
    }
    mesh.floor(x - w, from + board - 0.025, x + w, from + board, height, shade(BOARDS[0]!, 0.55));
  }
}

/** A flat floor of small fields. Only plants stand on it, because the bird passes through everything drawn here. */
export function addRoof(mesh: MeshBuilder, design: BuildingDesign, style: RoofStyle, seed: number): void {
  const { building } = design;
  if (style === 'deck') {
    addDeck(mesh, building, seed);
    return;
  }
  forEachField(design, seed, ({ x0, z0, x1, z1, chance, plantChance, isPath, isFree }) => {
    const { height } = building;
    if (style === 'terrace' && isFree && chance < SKYLIGHTS) {
      addSkylight(mesh, x0, z0, x1, z1, height);
    } else if (style === 'terrace' || isPath) {
      mesh.floor(x0, z0, x1, z1, height, pickField(SLABS, plantChance));
    } else {
      mesh.floor(x0, z0, x1, z1, height, pickField(GRASS, plantChance));
      if (isFree && chance > BARE) {
        mesh.asFoliage(height, () => addPlant(mesh, (x0 + x1) / 2, height, (z0 + z1) / 2, plantChance));
      }
    }
  });
}

const pickField = (options: readonly Color[], chance: number) =>
  chance < 0.5 ? options[0]! : options[chance < 0.75 ? 1 : 2]!;

/** Fields in other colours, skylights and plants, flat, to be drawn over the plain roof seen from afar. */
export function addRoofMarks(mesh: MeshBuilder, design: BuildingDesign, style: RoofStyle, seed: number): void {
  if (style === 'deck') return;
  const { height } = design.building;
  forEachField(design, seed, ({ x0, z0, x1, z1, chance, plantChance, isPath, isFree }) => {
    const isSkylight = style === 'terrace' && isFree && chance < SKYLIGHTS;
    if (isSkylight) {
      mesh.floor(x0 + 0.08, z0 + 0.08, x1 - 0.08, z1 - 0.08, height, GLASS);
    } else if (style === 'garden' && !isPath && isFree && chance > BARE) {
      const isBush = plantChance < 0.5;
      // As much colour as the plant shows from above.
      const half = isBush ? plantSize(plantChance) * 0.8 : 0.11;
      const color = isBush ? leafOf(plantChance) : leafOf(plantChance).clone().lerp(flowerOf(plantChance), 0.7);
      const [x, z] = [(x0 + x1) / 2, (z0 + z1) / 2];
      mesh.floor(x - half, z - half, x + half, z + half, height, color);
    } else if (plantChance >= 0.5) {
      mesh.floor(x0, z0, x1, z1, height, pickField(style === 'terrace' || isPath ? SLABS : GRASS, plantChance));
    }
  });
}

const SKYLIGHTS = 0.05;
/** Share of the fields of a garden without a plant. */
const BARE = 0.62;

interface Field {
  readonly x0: number;
  readonly z0: number;
  readonly x1: number;
  readonly z1: number;
  readonly chance: number;
  readonly plantChance: number;
  /** On one of the two paths that cross in the middle. */
  readonly isPath: boolean;
  /** Away from chimneys and other units. */
  readonly isFree: boolean;
}

function forEachField({ building, roof }: BuildingDesign, seed: number, visit: (field: Field) => void): void {
  const { x, z, width, depth } = building;
  const [west, north] = [x - width / 2 + COPING, z - depth / 2 + COPING];
  const [cellX, cellZ] = [(width - 2 * COPING) / CELLS, (depth - 2 * COPING) / CELLS];
  const middle = (CELLS - 1) / 2;
  for (let row = 0; row < CELLS; row++) {
    for (let column = 0; column < CELLS; column++) {
      const [x0, z0] = [west + column * cellX, north + row * cellZ];
      const [px, pz] = [x0 + cellX / 2, z0 + cellZ / 2];
      visit({
        x0,
        z0,
        x1: x0 + cellX,
        z1: z0 + cellZ,
        chance: noise(column, row, seed),
        plantChance: noise(row, column, seed + 1),
        isPath: row === middle || column === middle,
        isFree: roof.every(
          ({ box }) => Math.abs(px - box.x) > box.width / 2 + 0.35 || Math.abs(pz - box.z) > box.depth / 2 + 0.35,
        ),
      });
    }
  }
}

function addSkylight(mesh: MeshBuilder, x0: number, z0: number, x1: number, z1: number, y: number): void {
  const rim = 0.1;
  mesh.floor(x0, z0, x1, z0 + rim, y, TRIM);
  mesh.floor(x0, z1 - rim, x1, z1, y, TRIM);
  mesh.floor(x0, z0 + rim, x0 + rim, z1 - rim, y, TRIM);
  mesh.floor(x1 - rim, z0 + rim, x1, z1 - rim, y, TRIM);
  mesh.floor(x0 + rim, z0 + rim, x1 - rim, z1 - rim, y, GLASS);
}

const leafOf = (chance: number) => pickBy(LEAVES, (chance * 7) % 1);
const flowerOf = (chance: number) => pickBy(FLOWERS, (chance * 11) % 1);
const plantSize = (chance: number) => 0.22 + chance * 0.3;

/** A bush or a tuft of flowers, a little taller than the bird. */
function addPlant(mesh: MeshBuilder, x: number, y: number, z: number, chance: number): void {
  const leaf = leafOf(chance);
  if (chance < 0.5) {
    const size = plantSize(chance);
    mesh.round([x, y, z], y + size * 0.55, size * 0.75, size, 6, shade(leaf, 0.8), null);
    mesh.round([x, y + size * 0.55, z], y + size * 1.4, size, 0, 6, leaf);
    return;
  }
  const flower = flowerOf(chance);
  for (let i = 0; i < 4; i++) {
    const angle = i * 1.7 + chance * 9;
    const [px, pz] = [x + Math.sin(angle) * 0.22, z + Math.cos(angle) * 0.22];
    const tall = 0.14 + 0.03 * i;
    mesh.round([px, y, pz], y + tall, 0.07, 0, 3, leaf);
    mesh.round([px, y + tall - 0.02, pz], y + tall + 0.04, 0.06, 0, 5, flower);
  }
}
