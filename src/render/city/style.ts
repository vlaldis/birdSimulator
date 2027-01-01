import { Color } from 'three';
import { NEIGHBOUR_STYLES, type BuildingDesign } from '../../sim/city-design';
import type { Goods } from './parts';

export type RoofStyle = 'terrace' | 'garden' | 'deck';

export interface BuildingStyle {
  readonly wall: Color;
  /** Walls of the ground floor. */
  readonly ground: Color;
  /** Shutters, panels and doors. */
  readonly accent: Color;
  /** Alternating blocks along the corners. */
  readonly corners: boolean;
  readonly roof: RoofStyle;
}

const colors = (...values: number[]) => values.map((value) => new Color(value));

/** One wall colour per `variant % NEIGHBOUR_STYLES`, each with accents that suit it. */
const WALLS: readonly { wall: Color; accents: readonly Color[] }[] = [
  { wall: new Color(0xe0835f), accents: colors(0x2f7d78, 0xf4e3bd, 0x3d5a80) },
  { wall: new Color(0xf3dfb2), accents: colors(0x4f8a5b, 0xb5483a, 0x3f7fa6) },
  { wall: new Color(0xefbb55), accents: colors(0x8a3f35, 0x35706c, 0xf6ead0) },
  { wall: new Color(0xa5c196), accents: colors(0xf2e8cf, 0x8c4a3c, 0x35615a) },
  { wall: new Color(0x93bdd3), accents: colors(0xf5efe0, 0xd9694a, 0x34567a) },
  { wall: new Color(0xe9a9a0), accents: colors(0x6f8f72, 0x8b3f4d, 0xf7ecd9) },
];
const STONES = colors(0xe6d9c2, 0xcdbfae);
const ROOFS: readonly RoofStyle[] = ['terrace', 'garden', 'deck'];

export const SHOP_COLORS = colors(0xc9473a, 0x2c7a6b, 0x2f5f9a, 0xe08a2c, 0x7d4a86, 0x3c8a4a, 0xb83b66, 0x2b8ca3);
export const SHOPS: readonly { name: string; goods: Goods }[] = [
  { name: 'CAFE', goods: 'cups' },
  { name: 'DELI', goods: 'loaves' },
  { name: 'TOAST', goods: 'loaves' },
  { name: 'SHOES', goods: 'shoes' },
  { name: 'HATS', goods: 'hats' },
  { name: 'TEA', goods: 'cups' },
  { name: 'PIES', goods: 'loaves' },
  { name: 'SEEDS', goods: 'plants' },
  { name: 'FISH', goods: 'fish' },
  { name: 'TOOLS', goods: 'boxes' },
  { name: 'OATS', goods: 'boxes' },
  { name: 'SALAD', goods: 'plants' },
  { name: 'SODA', goods: 'boxes' },
  { name: 'PETS', goods: 'fish' },
];

if (WALLS.length !== NEIGHBOUR_STYLES) throw new Error('Every neighbour style needs a wall colour');

export function styleOf({ variant }: BuildingDesign): BuildingStyle {
  const { wall, accents } = WALLS[variant % NEIGHBOUR_STYLES]!;
  // Independent digits of the rest of the number.
  let rest = Math.floor(variant / NEIGHBOUR_STYLES);
  const pick = (options: number) => {
    const picked = rest % options;
    rest = Math.floor(rest / options);
    return picked;
  };
  const accent = accents[pick(accents.length)]!;
  const ground = [...STONES, wall.clone().multiplyScalar(0.8)][pick(3)]!;
  return { wall, ground, accent, corners: pick(2) === 0, roof: ROOFS[pick(ROOFS.length)]! };
}

/** Repeatable numbers in [0, 1) for decoration. */
export function noise(a: number, b: number, c = 0): number {
  let hash = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(c, 1440662683);
  hash = Math.imul(hash ^ (hash >>> 15), 1274126177);
  hash = Math.imul(hash ^ (hash >>> 13), 1911520717);
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
}

export const pickBy = <T>(options: readonly T[], chance: number): T => options[Math.floor(chance * options.length)]!;
