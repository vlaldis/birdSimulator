import { Color } from 'three';
import type { FurnitureKind } from '../../sim/furniture';
import { MeshBuilder, shade, type Point } from './mesh-builder';
import { TRIM } from './parts';
import { noise, pickBy } from './style';

/**
 * One piece of furniture, standing at the origin and facing +Z, where the road is. X is its long side. Solid parts fill
 * the box that the bird collides with.
 */
export interface FurnitureModel {
  readonly solid: MeshBuilder;
  /** Sways in the wind. The bird flies through it. */
  readonly foliage: MeshBuilder;
}
export type Detail = 'near' | 'far';

const colors = (...values: number[]) => values.map((value) => new Color(value));
const GREENS = colors(0x7cbd55, 0x59a85e, 0xa3cd5b, 0x4ba07a);
/** In blossom and in autumn colours, for a cheerful street. */
const BRIGHT = colors(0xf7a8bb, 0xfbd2d8, 0xfac352, 0xf7965a);
const BRIGHT_SHARE = 0.25;
const BARK = new Color(0xa97c58);
const IRONS = colors(0x2d5a5c, 0x34486b, 0x3c5f46);
const WOODS = colors(0xdb9a60, 0xe8b070, 0xcb8a56);
const BINS = colors(0xe2604a, 0x2f8f83, 0xf0b53c, 0x3f78ae);
const FLOWERS = colors(0xe8604c, 0xf3c23c, 0xf08fb0, 0xfaf1e4);
const LIGHT = new Color(0xfff0b8);
const DARK = new Color(0x2a3036);

/** Lowest point of the foliage, above the splat cam and below the top of the trunk. */
export const CROWN_BOTTOM = 3.2;
/** Number of different models of each kind. Trees also differ in size and direction. */
export const MODELS: Readonly<Record<FurnitureKind, number>> = { tree: 32, lamp: 9, bench: 9, bin: 4 };

/** A round or pointed body of a few flat faces. Darker below, where no light comes from. */
function addBlob(
  mesh: MeshBuilder,
  [x, y, z]: Point,
  [radius, half]: readonly [number, number],
  /** Height and width of each ring as shares, from the bottom to the top. */
  rings: readonly (readonly [number, number])[],
  sides: number,
  color: Color,
  seed: number,
): void {
  const at = (ring: number, side: number): Point => {
    const [height, width] = rings[ring]!;
    const corner = side % sides;
    const angle = ((corner + (ring % 2) / 2) / sides) * Math.PI * 2;
    // Uneven, so that it looks grown.
    const reach = radius * width * (0.9 + 0.2 * noise(corner, ring, seed));
    return [x + Math.sin(angle) * reach, y + height * half, z + Math.cos(angle) * reach];
  };
  const toneAt = (height: number) => shade(color, 0.88 + 0.16 * height);
  for (let ring = 0; ring + 1 < rings.length; ring++) {
    const [low, high] = [toneAt(rings[ring]![0]), toneAt(rings[ring + 1]![0])];
    for (let side = 0; side < sides; side++) {
      const [a, b, c, d] = [at(ring, side), at(ring, side + 1), at(ring + 1, side + 1), at(ring + 1, side)];
      // Two triangles that meet along the shorter diagonal of the twisted face; a tip leaves only one.
      const isTwisted = ring % 2 === 0;
      if (rings[ring + 1]![1] === 0) mesh.quad(a, b, d, d, low, undefined, high);
      else if (rings[ring]![1] === 0) mesh.quad(a, c, d, d, low, undefined, high);
      else if (isTwisted) {
        mesh.quad(a, b, d, d, low, undefined, high);
        mesh.quad(d, b, c, c, high, undefined, high);
      } else {
        mesh.quad(a, b, c, c, low, undefined, high);
        mesh.quad(a, c, d, d, low, undefined, high);
      }
    }
  }
}

const BALL = { near: [[-1, 0], [-0.62, 0.78], [0.12, 1], [0.72, 0.64], [1, 0]], far: [[-1, 0], [-0.3, 0.95], [0.5, 0.82], [1, 0]] } as const;
const CONE = { near: [[-1, 0], [-0.84, 1], [1, 0]], far: [[-1, 0], [-0.84, 1], [1, 0]] } as const;

const BUD = [[-1, 0], [0.1, 1], [1, 0]] as const;

type Blob = { at: Point; size: readonly [number, number]; form: typeof BALL | typeof CONE; isSmall?: boolean };
/** Crowns with their lowest point at `CROWN_BOTTOM`. The small parts are left out from afar. */
const CROWNS: readonly (readonly Blob[])[] = [
  // Round, with a smaller ball on each side.
  [
    { at: [0, 4.65, 0], size: [1.3, 1.45], form: BALL },
    { at: [0.75, 4.45, 0.45], size: [0.75, 0.75], form: BALL, isSmall: true },
    { at: [-0.7, 5.2, -0.35], size: [0.75, 0.75], form: BALL, isSmall: true },
  ],
  // Three cones on top of each other.
  [
    { at: [0, 4.1, 0], size: [1.3, 0.9], form: CONE },
    { at: [0, 5, 0], size: [1.02, 0.85], form: CONE },
    { at: [0, 5.8, 0], size: [0.72, 0.75], form: CONE },
  ],
  // Slim.
  [
    { at: [0, 4.95, 0], size: [0.98, 1.75], form: BALL },
    { at: [0.45, 4.25, -0.3], size: [0.62, 0.7], form: BALL, isSmall: true },
  ],
  // Wide, with a second ball on top.
  [
    { at: [0, 4.2, 0], size: [1.45, 1], form: BALL },
    { at: [0.2, 5.3, 0.1], size: [0.95, 0.85], form: BALL },
  ],
];

function createTree(model: number, detail: Detail): FurnitureModel {
  const solid = new MeshBuilder();
  const foliage = new MeshBuilder();
  const isNear = detail === 'near';
  const blobs = CROWNS[model % CROWNS.length]!;
  const isBright = noise(model, 1) < BRIGHT_SHARE && blobs[0]!.form === BALL;
  const color = pickBy(isBright ? BRIGHT : GREENS, noise(model, 2));
  solid.round([0, 0, 0], 3.4, 0.17, 0.11, isNear ? 6 : 3, BARK, null);
  for (const [i, { at, size, form, isSmall }] of blobs.entries()) {
    if (isSmall && !isNear) continue;
    const sides = isNear ? (isSmall ? 6 : 7) : 5;
    addBlob(foliage, at, size, isSmall ? form.far : form[detail], sides, shade(color, 1 + 0.06 * i), model * 7 + i);
  }
  return { solid, foliage };
}

function createLamp(model: number, detail: Detail): FurnitureModel {
  const solid = new MeshBuilder();
  const foliage = new MeshBuilder();
  const iron = IRONS[model % IRONS.length]!;
  const column = (half: number, from: number, to: number, color: Color, isOpen = false) =>
    solid.box([-half, from, -half], [half, to, half], color, undefined, isOpen);
  const flower = pickBy(FLOWERS, noise(model, 5));
  const hasFlowers = model % 3 !== 0;
  if (detail === 'far') {
    column(0.085, 0, 3, iron, true);
    column(0.15, 3, 3.5, LIGHT, true);
    column(0.18, 3.5, 3.6, iron);
    if (hasFlowers) addBlob(foliage, [0, 2.42, 0], [0.32, 0.2], BUD, 4, flower, model);
    return { solid, foliage };
  }
  column(0.12, 0, 0.42, iron);
  column(0.085, 0.42, 2.9, iron, true);
  column(0.11, 1.05, 1.13, TRIM);
  // The lantern widens towards its flat roof.
  solid.underside(-0.13, -0.13, 0.13, 0.13, 2.9, iron);
  column(0.13, 2.9, 3.02, iron);
  const glass = (half: number, y: number): Point[] => [[-half, y, half], [half, y, half], [half, y, -half], [-half, y, -half]];
  const [low, high] = [glass(0.1, 3.02), glass(0.15, 3.48)];
  for (let side = 0; side < 4; side++) {
    const next = (side + 1) % 4;
    solid.quad(low[side]!, low[next]!, high[next]!, high[side]!, shade(LIGHT, 0.92), undefined, LIGHT);
  }
  solid.underside(-0.18, -0.18, 0.18, 0.18, 3.48, iron);
  column(0.18, 3.48, 3.6, iron);
  if (hasFlowers) {
    // A wreath of flowers around the post, in a green bowl.
    addBlob(foliage, [0, 2.33, 0], [0.3, 0.15], BUD, 6, GREENS[1]!, model);
    for (let i = 0; i < 5; i++) {
      const angle = (i / 5) * Math.PI * 2;
      addBlob(foliage, [Math.sin(angle) * 0.2, 2.45 + 0.03 * (i % 2), Math.cos(angle) * 0.2], [0.13, 0.1], BALL.far, 4, i % 2 ? shade(flower, 1.1) : flower, i);
    }
  }
  return { solid, foliage };
}

/** Closed down to the ground, because its box is. The backrest is thin enough to fly through. */
function createBench(model: number, detail: Detail): FurnitureModel {
  const solid = new MeshBuilder();
  const wood = WOODS[model % WOODS.length]!;
  const iron = IRONS[Math.floor(model / WOODS.length) % IRONS.length]!;
  const board = (bottom: number, top: number, color: Color) => {
    // With a back and an underside, seen by people and birds behind it.
    solid.box([-0.8, bottom, -0.2], [0.8, top, -0.14], color);
    if (detail === 'near') solid.underside(-0.8, -0.2, 0.8, -0.14, bottom, shade(color, 0.7));
  };
  if (detail === 'far') {
    solid.box([-0.8, 0, -0.2], [0.8, 0.45, 0.2], wood);
    board(0.58, 0.9, wood);
    return { solid, foliage: new MeshBuilder() };
  }
  solid.box([-0.76, 0, -0.18], [0.76, 0.38, 0.17], shade(iron, 0.8), undefined, true);
  for (const x of [-0.8, 0.7]) solid.box([x, 0, -0.2], [x + 0.1, 0.39, 0.2], iron, undefined, true);
  solid.box([-0.8, 0.38, -0.2], [0.8, 0.45, 0.2], wood, undefined, true);
  // Planks with dark gaps, flat in one plane.
  const planks = [-0.2, -0.08, -0.06, 0.06, 0.08, 0.2];
  for (let i = 0; i + 1 < planks.length; i++) {
    solid.floor(-0.8, planks[i]!, 0.8, planks[i + 1]!, 0.45, i % 2 ? shade(wood, 0.5) : shade(wood, i === 2 ? 1.08 : 1));
  }
  solid.underside(-0.8, 0.17, 0.8, 0.2, 0.38, shade(wood, 0.6));
  for (const x of [-0.62, 0.56]) solid.box([x, 0.45, -0.19], [x + 0.06, 0.88, -0.15], iron);
  board(0.56, 0.68, wood);
  board(0.76, 0.9, shade(wood, 1.06));
  return { solid, foliage: new MeshBuilder() };
}

function createBin(model: number, detail: Detail): FurnitureModel {
  const solid = new MeshBuilder();
  const color = BINS[model % BINS.length]!;
  const box = (half: number, from: number, to: number, paint: Color, isOpen = false) =>
    solid.box([-half, from, -half], [half, to, half], paint, undefined, isOpen);
  if (detail === 'far') {
    box(0.205, 0, 0.66, color, true);
    box(0.225, 0.66, 0.75, TRIM);
    return { solid, foliage: new MeshBuilder() };
  }
  box(0.19, 0, 0.08, DARK, true);
  box(0.205, 0.08, 0.66, color, true);
  // A stripe, and the slot on the side of the road.
  for (const [half, bottom, top, paint] of [[0.207, 0.2, 0.3, TRIM], [0.209, 0.46, 0.58, DARK]] as const) {
    if (paint === DARK) solid.panel([-0.13, bottom, 0.13, top], half, paint);
    else box(half, bottom, top, paint, true);
  }
  solid.underside(-0.225, -0.225, 0.225, 0.225, 0.66, shade(TRIM, 0.7));
  box(0.225, 0.66, 0.75, TRIM, true);
  solid.floor(-0.225, -0.225, 0.225, 0.225, 0.75, TRIM);
  return { solid, foliage: new MeshBuilder() };
}

const CREATE = { tree: createTree, lamp: createLamp, bench: createBench, bin: createBin };
export const createFurnitureModel = (kind: FurnitureKind, model: number, detail: Detail): FurnitureModel => CREATE[kind](model, detail);
