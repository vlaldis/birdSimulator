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
const SLABS = colors(0xd9c3a2, 0xcfb695, 0xe0ccad, 0xc9b08f);
const BOARDS = colors(0xb98757, 0xc3915f, 0xaf7e50, 0xbd8b5c);
const GRASS = colors(0x8bb052, 0x96ba5a, 0x82a64c);
const LEAVES = colors(0x5f9a48, 0x74ab50, 0x4d8a4a);
const FLOWERS = colors(0xe8604c, 0xf3c23c, 0xf5efe6, 0xc56bb0);
/** Close to the average of each roof, for buildings seen from afar. */
export const ROOF_COLORS: Readonly<Record<RoofStyle, Color>> = {
  terrace: new Color(0xd2ba99),
  garden: new Color(0x95ae5b),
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
export function addRoof(mesh: MeshBuilder, { building, roof }: BuildingDesign, style: RoofStyle, seed: number): void {
  if (style === 'deck') {
    addDeck(mesh, building, seed);
    return;
  }
  const { x, z, width, depth, height } = building;
  const [west, north] = [x - width / 2 + COPING, z - depth / 2 + COPING];
  const [cellX, cellZ] = [(width - 2 * COPING) / CELLS, (depth - 2 * COPING) / CELLS];
  const middle = (CELLS - 1) / 2;
  const isFree = (px: number, pz: number) =>
    roof.every(({ box }) => Math.abs(px - box.x) > box.width / 2 + 0.35 || Math.abs(pz - box.z) > box.depth / 2 + 0.35);

  for (let row = 0; row < CELLS; row++) {
    for (let column = 0; column < CELLS; column++) {
      const chance = noise(column, row, seed);
      const [x0, z0] = [west + column * cellX, north + row * cellZ];
      const [x1, z1] = [x0 + cellX, z0 + cellZ];
      const free = isFree((x0 + x1) / 2, (z0 + z1) / 2);
      if (style === 'terrace' && free && chance < 0.05) {
        addSkylight(mesh, x0, z0, x1, z1, height);
      } else if (style === 'terrace' || row === middle || column === middle) {
        mesh.floor(x0, z0, x1, z1, height, pickBy(SLABS, chance));
      } else {
        mesh.floor(x0, z0, x1, z1, height, pickBy(GRASS, chance));
        if (free && chance > 0.62) addPlant(mesh, (x0 + x1) / 2, height, (z0 + z1) / 2, noise(row, column, seed + 1));
      }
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

/** A bush or a tuft of flowers, a little taller than the bird. */
function addPlant(mesh: MeshBuilder, x: number, y: number, z: number, chance: number): void {
  const leaf = pickBy(LEAVES, (chance * 7) % 1);
  if (chance < 0.5) {
    const size = 0.22 + chance * 0.3;
    mesh.round([x, y, z], y + size * 0.55, size * 0.75, size, 6, shade(leaf, 0.8));
    mesh.round([x, y + size * 0.55, z], y + size * 1.4, size, 0, 6, leaf);
    return;
  }
  const flower = pickBy(FLOWERS, (chance * 11) % 1);
  for (let i = 0; i < 4; i++) {
    const angle = i * 1.7 + chance * 9;
    const [px, pz] = [x + Math.sin(angle) * 0.22, z + Math.cos(angle) * 0.22];
    const tall = 0.14 + 0.03 * i;
    mesh.round([px, y, pz], y + tall, 0.07, 0.015, 3, leaf);
    mesh.round([px, y + tall, pz], y + tall + 0.05, 0.055, 0.02, 5, flower, shade(FLOWERS[1]!, 0.95));
  }
}
