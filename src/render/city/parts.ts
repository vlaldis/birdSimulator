import { Color } from 'three';
import type { RoofUnitKind } from '../../sim/city-design';
import { MeshBuilder, RECESS, shade, TINT, type Point, type Rect, type Tint } from './mesh-builder';

/** Size the facade parts are drawn in; placing them stretches them a little. */
export const BAY_WIDTH = 3.2;
export const STOREY_HEIGHT = 3;
export const GROUND_HEIGHT = 4;
export const CORNICE_HEIGHT = 0.34;

/** Nothing may stick out of a wall further than this, because the camera comes within 0.1 m. */
export const LEDGE = 0.06;
const GLASS_DEPTH = -0.16;
const DISPLAY_DEPTH = -0.32;

const WHITE = new Color(0xffffff);
export const TRIM = new Color(0xf6ecd8);
const FRAME = new Color(0xfbf7ec);
export const GLASS = new Color(0x3f6f8c);
export const GLASS_TOP = new Color(0x86b9d0);
const GLINT = new Color(0xb9dcea);
const GLINT_LOW = new Color(0x6f9fb8);
const IRON = new Color(0x4a4d55);
const BRASS = new Color(0xf0b93a);
const CABLE = new Color(0x9aa3aa);
const LIGHT_METAL = new Color(0xe4e6e2);
const BRICK = new Color(0xb9614a);
const POT = new Color(0xd98a5c);
/** Back wall of a shop window; also its colour from afar. */
export const DISPLAY = new Color(0xffdf9e);

const inset = ([left, bottom, right, top]: Rect, by: number): Rect => [left + by, bottom + by, right - by, top - by];

/** The openings of the two window styles, also used for the simple version seen from afar. */
export const WINDOWS: readonly { opening: Rect; panes: number; accents: readonly Rect[] }[] = [
  {
    opening: [1, 0.78, 2.2, 2.5],
    panes: 2,
    accents: [
      [0.5, 0.78, 0.94, 2.5],
      [2.26, 0.78, 2.7, 2.5],
    ],
  },
  { opening: [0.55, 0.95, 2.65, 2.45], panes: 3, accents: [[0.55, 0.3, 2.65, 0.8]] },
];
export const SURROUND = 0.1;
/** Width of the wooden frame around the panes. */
const WINDOW_FRAME = 0.08;
/** Height of the bar across the window with shutters. */
const CROSSBAR = 1.95;
export const grown = (rect: Rect, by: number) => inset(rect, -by);

/** A pane with a slanted reflection, darker towards the bottom. */
function addPane(part: MeshBuilder, [left, bottom, right, top]: Rect, z: number): void {
  const width = right - left;
  const slant = width * 0.3;
  const cuts = [0, 0.38, 0.56, 1].map((share) => left + share * width);
  for (let i = 0; i < 3; i++) {
    const [from, to] = [cuts[i]!, cuts[i + 1]!];
    const low = (x: number) => (x === left || x === right ? x : x - slant);
    const glint = i === 1;
    part.quad(
      [low(from), bottom, z],
      [low(to), bottom, z],
      [to, top, z],
      [from, top, z],
      glint ? GLINT_LOW : GLASS,
      TINT.glass,
      glint ? GLINT : GLASS_TOP,
    );
  }
}

/** A frame in the opening with `panes` side by side and an optional crossbar. */
function addWindow(part: MeshBuilder, opening: Rect, panes: number, crossbar?: number): void {
  const front = GLASS_DEPTH + 0.05;
  const [left, bottom, right, top] = inset(opening, WINDOW_FRAME);
  part.frame(opening, front, [left, bottom, right, top], front, FRAME);
  part.asFine(() => part.frame([left, bottom, right, top], front, [left, bottom, right, top], GLASS_DEPTH, FRAME, TINT.none, RECESS));
  part.asLasting(() => addPanes(part, [left, bottom, right, top], panes, front, crossbar));
}

function addPanes(part: MeshBuilder, [left, bottom, right, top]: Rect, panes: number, front: number, crossbar?: number): void {
  const width = (right - left) / panes;
  for (let i = 0; i < panes; i++) {
    const pane: Rect = [left + i * width, bottom, left + (i + 1) * width, top];
    if (i === 0) addPane(part, pane, GLASS_DEPTH);
    else part.panel(pane, GLASS_DEPTH, GLASS, TINT.glass, GLASS_TOP);
    if (i > 0) addBar(part, [left + i * width - 0.035, bottom, left + i * width + 0.035, top], front);
  }
  if (crossbar !== undefined) addBar(part, [left, crossbar - 0.03, right, crossbar + 0.03], front - 0.008);
}

/** A bar over the glass; only the faces that can be seen. */
function addBar(part: MeshBuilder, rect: Rect, front: number): void {
  const [left, bottom, right, top] = rect;
  part.panel(rect, front, FRAME);
  part.asFine(() => {
    if (right - left < top - bottom) {
      part.quad([right, bottom, front], [right, bottom, GLASS_DEPTH], [right, top, GLASS_DEPTH], [right, top, front], shade(FRAME, 0.8));
      part.quad([left, bottom, GLASS_DEPTH], [left, bottom, front], [left, top, front], [left, top, GLASS_DEPTH], shade(FRAME, 0.8));
    } else {
      part.quad([left, bottom, GLASS_DEPTH], [right, bottom, GLASS_DEPTH], [right, bottom, front], [left, bottom, front], shade(FRAME, 0.6));
    }
  });
}

/** What lies around the panes as it looks from so far away that the switch to or from the real ones is not seen. */
function addPlainWindow(part: MeshBuilder, style: 0 | 1): void {
  const { opening, accents } = WINDOWS[style]!;
  // Recess and window frame in one slope.
  part.frame(opening, 0.03, inset(opening, WINDOW_FRAME), GLASS_DEPTH, TRIM, TINT.none, [1, 0.88, 0.92, 0.88]);
  for (const rect of accents) part.panel(rect, 0.045, shade(WHITE, 0.88), TINT.accent);
}

/** One storey high piece of wall with a window. */
export function createBay(style: 0 | 1): MeshBuilder {
  const part = new MeshBuilder();
  const { opening, panes, accents } = WINDOWS[style]!;
  const surround = grown(opening, SURROUND);
  part.asLasting(() => {
    part.frame([0, 0, BAY_WIDTH, STOREY_HEIGHT], 0, surround, 0, WHITE, TINT.wall);
    // Continues in the next bay, so it needs no ends.
    part.panel([0, 0, BAY_WIDTH, 0.12], 0.045, TRIM);
  });
  part.asPlain(() => addPlainWindow(part, style));
  // Stone around the window, then into the recess.
  part.asFine(() => part.frame(surround, 0, surround, 0.03, TRIM));
  part.asLasting(() => part.frame(surround, 0.03, opening, 0.03, TRIM));
  part.frame(opening, 0.03, opening, GLASS_DEPTH + 0.05, TRIM, TINT.none, RECESS);
  addLastingBlock(part, [surround[0] - 0.06, opening[1] - 0.12, surround[2] + 0.06, opening[1]], LEDGE, TRIM);
  part.quad([0, 0.12, 0.045], [BAY_WIDTH, 0.12, 0.045], [BAY_WIDTH, 0.12, 0], [0, 0.12, 0], TRIM);
  part.asFine(() => part.quad([0, 0, 0], [BAY_WIDTH, 0, 0], [BAY_WIDTH, 0, 0.045], [0, 0, 0.045], TRIM));

  if (style === 0) {
    addWindow(part, opening, panes, CROSSBAR);
    for (const shutter of accents) {
      part.block(shutter, 0, 0.045, WHITE, TINT.accent);
      const [left, bottom, right, top] = inset(shutter, 0.07);
      // A recess drawn as shade: dark under the upper edge.
      part.panel([left, bottom, right, top], 0.056, shade(WHITE, 0.95), TINT.accent, shade(WHITE, 0.62));
    }
  } else {
    addWindow(part, opening, panes);
    for (const panel of accents) {
      part.block(panel, 0, 0.03, WHITE, TINT.accent);
      part.panel(inset(panel, 0.09), 0.045, shade(WHITE, 1.12), TINT.accent, shade(WHITE, 0.85));
    }
  }
  return part;
}

/** What a shop shows on its shelves. */
export type Goods = 'shoes' | 'hats' | 'fish' | 'cups' | 'loaves' | 'plants' | 'boxes';
export const GOODS: readonly Goods[] = ['shoes', 'hats', 'fish', 'cups', 'loaves', 'plants', 'boxes'];

const [RED, YELLOW, GREEN, BLUE, CREAM, PINK, ORANGE] = [0xe2553f, 0xf2b134, 0x4aa36c, 0x3f7fc1, 0xf7efe0, 0xb765a0, 0xec8a3c].map(
  (color) => new Color(color),
) as [Color, Color, Color, Color, Color, Color, Color];
const [CRUST, SILVER, LEATHER] = [0xc98442, 0x9fc3d4, 0x7a4a32].map((color) => new Color(color)) as [Color, Color, Color];

/** Length of one row of goods. A window shows one or two next to each other on each shelf. */
export const GOODS_WIDTH = 1.3;
const GOODS_DEPTH = 0.16;
/** Keeps labels and overlapping pieces from flickering in the surface behind them. */
const RAISED = 0.012;
/** What a row of goods looks like from afar. */
export const GOODS_COLORS: Readonly<Record<Goods, Color>> = {
  shoes: new Color(0xa86a4c),
  hats: new Color(0xa88a70),
  fish: new Color(0xc9a884),
  cups: new Color(0xb9a27c),
  loaves: new Color(0xd09a55),
  plants: new Color(0x9a8f5a),
  boxes: new Color(0x9a8a62),
};

/** Four things on a shelf, whose front edge is the X axis and which the wall behind it closes at -`GOODS_DEPTH`. */
export function createGoods(goods: Goods): MeshBuilder {
  const part = new MeshBuilder();
  /** Corners left low, right low, right high, left high. Overlapping pieces are raised. Labels have no sides, others only from close up. */
  const shape = (color: Color, corners: readonly [number, number][], layer: 'base' | 'raised' | 'label' = 'base') => {
    const front = layer === 'base' ? 0 : RAISED;
    const [a, b, c, d] = corners.map(([x, y]): Point => [x, y, front]) as [Point, Point, Point, Point];
    part.quad(a, b, c, d, shade(color, 0.9), TINT.none, color);
    if (layer === 'label') return;
    part.asFine(() => {
      for (let side = 0; side < 4; side++) {
        const [from, to] = [corners[side]!, corners[(side + 1) % 4]!];
        // From the front edge backwards, seen from outside.
        part.quad([to[0], to[1], front], [from[0], from[1], front], [from[0], from[1], -GOODS_DEPTH], [to[0], to[1], -GOODS_DEPTH], shade(color, side === 2 ? 0.85 : 0.7));
      }
    });
  };
  const box = (color: Color, x: number, y: number, width: number, height: number, layer: 'base' | 'raised' | 'label' = 'base') =>
    shape(color, [[x, y], [x + width, y], [x + width, y + height], [x, y + height]], layer);

  for (let i = 0; i < 4; i++) {
    const x = 0.04 + i * 0.32;
    if (goods === 'shoes') {
      const color = [RED, LEATHER, BLUE, YELLOW][i]!;
      shape(color, [[x, 0.03], [x + 0.27, 0.03], [x + 0.25, 0.1], [x, 0.14]]);
      box(color, x, 0.13, 0.12, i % 2 ? 0.05 : 0.17, 'raised');
      box(CREAM, x, 0, 0.28, 0.03);
    } else if (goods === 'hats') {
      const color = [LEATHER, PINK, GREEN, CREAM][i]!;
      box(color, x, 0.02, 0.28, 0.035);
      shape(color, [[x + 0.05, 0.095], [x + 0.23, 0.095], [x + 0.2, i % 2 ? 0.2 : 0.3], [x + 0.08, i % 2 ? 0.2 : 0.3]]);
      box([YELLOW, CREAM, RED, BLUE][i]!, x + 0.05, 0.055, 0.18, 0.04, 'raised');
    } else if (goods === 'fish') {
      const color = i % 2 ? ORANGE : SILVER;
      const y = 0.09 + (i % 2) * 0.05;
      shape(color, [[x, y], [x + 0.1, y - 0.07], [x + 0.21, y], [x + 0.1, y + 0.08]]);
      shape(color, [[x + 0.19, y], [x + 0.28, y - 0.06], [x + 0.28, y + 0.07], [x + 0.19, y]], 'raised');
    } else if (goods === 'cups') {
      const color = [CREAM, BLUE, YELLOW, RED][i]!;
      const height = i === 1 ? 0.26 : 0.15;
      shape(color, [[x + 0.04, 0], [x + 0.17, 0], [x + 0.2, height], [x + 0.01, height]]);
      box(color, x + 0.19, height * 0.35, 0.06, height * 0.45);
    } else if (goods === 'loaves') {
      const height = i % 2 ? 0.12 : 0.17;
      shape(CRUST, [[x, 0], [x + 0.28, 0], [x + 0.22, height], [x + 0.06, height]]);
      shape(shade(YELLOW, 1.05), [[x + 0.1, height * 0.55], [x + 0.15, height * 0.45], [x + 0.19, height * 0.9], [x + 0.14, height]], 'label');
    } else if (goods === 'plants') {
      shape(POT, [[x + 0.06, 0], [x + 0.18, 0], [x + 0.21, 0.12], [x + 0.03, 0.12]]);
      shape(GREEN, [[x + 0.06, 0.12], [x + 0.18, 0.12], [x + 0.26, 0.24], [x - 0.02, 0.24]]);
      shape(i % 2 ? GREEN : [RED, PINK, PINK, YELLOW][i]!, [[x - 0.02, 0.24], [x + 0.26, 0.24], [x + 0.16, 0.36], [x + 0.08, 0.36]]);
    } else {
      const height = [0.22, 0.33, 0.17, 0.28][i]!;
      box([RED, BLUE, YELLOW, GREEN][i]!, x, 0, 0.25, height);
      box(CREAM, x + 0.04, height * 0.35, 0.17, height * 0.3, 'label');
    }
  }
  return part;
}

/** The shop windows of the two kinds, inside their frames. */
const DISPLAYS: readonly Rect[] = [
  [0.29, 0.64, 1.91, 2.83],
  [0.29, 0.54, 2.91, 2.83],
];
const shelfHeight = ([, bottom, , top]: Rect) => (bottom + top) / 2;

/** Where the rows of goods stand in a shop: their left ends on both shelves. */
export const GOODS_PLACES: readonly (readonly Point[])[] = DISPLAYS.map((window) => {
  const rows = Math.floor((window[2] - window[0]) / GOODS_WIDTH);
  const gap = (window[2] - window[0] - rows * GOODS_WIDTH) / (rows + 1);
  return [window[1], shelfHeight(window)].flatMap((y) =>
    Array.from({ length: rows }, (_, i): Point => [window[0] + gap + i * (GOODS_WIDTH + gap), y, DISPLAY_DEPTH + GOODS_DEPTH]),
  );
});

/** A lit shop window with a shelf, set back behind a frame in the accent colour. */
function addDisplay(part: MeshBuilder, window: Rect): void {
  const opening = grown(window, 0.09);
  const [left, , right] = window;
  part.asLasting(() => {
    part.frame(opening, 0, window, 0, WHITE, TINT.accent);
    part.frame(window, 0, window, DISPLAY_DEPTH, shade(DISPLAY, 0.9), TINT.none, RECESS);
    part.panel(window, DISPLAY_DEPTH, shade(DISPLAY, 0.72), TINT.none, DISPLAY);
  });
  const shelf = shelfHeight(window);
  part.block([left, shelf - 0.04, right, shelf], DISPLAY_DEPTH, DISPLAY_DEPTH + 0.18, shade(TRIM, 0.85));
}

/** Where the name of a shop goes. */
export const SIGN: Rect = [0.2, 3.05, 3, 3.6];
export const SIGN_FRONT = 0.02;
const SHOPFRONT: Rect = [0.2, 0, 3, 2.92];

/** A block on the wall whose front is visible from afar. */
function addLastingBlock(part: MeshBuilder, rect: Rect, front: number, color: Color, tint: Tint = TINT.none): void {
  part.asLasting(() => part.panel(rect, front, color, tint));
  part.asFine(() => part.frame(rect, 0, rect, front, color, tint));
}

/** Ground floor with a shop: with its entrance (0), or a wide window under a striped blind (1). */
export function createShop(kind: 0 | 1): MeshBuilder {
  const part = new MeshBuilder();
  part.asLasting(() => part.frame([0, 0, BAY_WIDTH, GROUND_HEIGHT], 0, SHOPFRONT, 0, WHITE, TINT.wall));
  // The board of the sign lies over the plain wall above the shop.
  addLastingBlock(part, SIGN, SIGN_FRONT, WHITE, TINT.accent);
  addLastingBlock(part, [0.12, 3.6, 3.08, 3.7], LEDGE, TRIM);
  if (kind === 0) {
    addDisplay(part, DISPLAYS[0]!);
    part.asLasting(() => part.panel([0.2, 0, 2, 0.55], 0, shade(WHITE, 0.85), TINT.accent));
    part.panel([0.32, 0.12, 1.88, 0.43], 0.03, WHITE, TINT.accent);
    addGlassDoor(part, [2, 0, 3, 2.92]);
  } else {
    addDisplay(part, DISPLAYS[1]!);
    part.asLasting(() => part.panel([0.2, 0, 3, 0.45], 0, shade(WHITE, 0.85), TINT.accent));
    part.panel([0.32, 0.1, 2.88, 0.35], 0.03, WHITE, TINT.accent);
    part.asLasting(() => addBlind(part));
  }
  return part;
}

function addGlassDoor(part: MeshBuilder, door: Rect): void {
  const [left, , right, top] = door;
  const pane: Rect = [left + 0.13, 0.5, right - 0.13, 2.25];
  const light: Rect = [left + 0.13, 2.4, right - 0.13, top - 0.1];
  const front = GLASS_DEPTH + 0.06;
  part.asPlain(() => {
    const glass: Rect = [pane[0], pane[1], pane[2], light[3]];
    part.frame(door, 0, glass, GLASS_DEPTH, shade(WHITE, 0.95), TINT.accent);
    addPane(part, glass, GLASS_DEPTH);
    part.panel([glass[0], pane[3], glass[2], light[1]], front, WHITE, TINT.accent);
  });
  part.frame(door, 0, door, front, WHITE, TINT.accent, RECESS);
  part.frame([left, 0, right, 2.33], front, pane, front, WHITE, TINT.accent);
  part.frame([left, 2.33, right, top], front, light, front, WHITE, TINT.accent);
  for (const glass of [pane, light]) {
    part.frame(glass, front, glass, GLASS_DEPTH, WHITE, TINT.accent, RECESS);
    addPane(part, glass, GLASS_DEPTH);
  }
  part.block([left + 0.05, 1.05, left + 0.1, 1.5], front, front + 0.07, BRASS);
}

const BLIND: Rect = [0.2, 2.42, 3, 2.94];
const STRIPES = 9;
const stripeAt = (i: number): Rect => {
  const width = (BLIND[2] - BLIND[0]) / STRIPES;
  return [BLIND[0] + i * width, BLIND[1], BLIND[0] + (i + 1) * width, BLIND[3]];
};
/** The stripes of a blind that are not in the colour of the shop. */
export const WHITE_STRIPES: readonly Rect[] = [1, 3, 5, 7].map(stripeAt);

/** Striped cloth hanging flat against the shop, with a tip under each stripe. */
function addBlind(part: MeshBuilder): void {
  const z = LEDGE - 0.01;
  for (let i = 0; i < STRIPES; i++) {
    const [from, bottom, to, top] = stripeAt(i);
    const [color, tint] = i % 2 ? ([FRAME, TINT.none] as const) : ([WHITE, TINT.accent] as const);
    part.panel([from, bottom, to, top], z, shade(color, 0.85), tint, color);
    const tip: Point = [(from + to) / 2, bottom - 0.12, z];
    part.quad([from, bottom, z], tip, [to, bottom, z], [from, bottom, z], shade(color, 0.85), tint);
  }
}

/** Ground floor with the front door of the house. */
export function createDoor(): MeshBuilder {
  const part = new MeshBuilder();
  const opening: Rect = [0.95, 0, 2.25, 3];
  const surround: Rect = [0.75, 0, 2.45, 3.22];
  part.frame([0, 0, BAY_WIDTH, GROUND_HEIGHT], 0, surround, 0, WHITE, TINT.wall);
  part.frame(surround, 0, surround, 0.05, TRIM);
  part.frame(surround, 0.05, opening, 0.05, TRIM);
  part.block([0.65, 3.22, 2.55, 3.36], 0, LEDGE, TRIM);
  for (const plinth of [
    [0, 0, 0.75, 0.45],
    [2.45, 0, BAY_WIDTH, 0.45],
  ] as const) part.block(plinth, 0, 0.03, shade(WHITE, 0.8), TINT.wall);

  const front = GLASS_DEPTH + 0.04;
  part.frame(opening, 0.05, opening, front, TRIM, TINT.none, RECESS);
  const [left, , right, top] = opening;
  const light: Rect = [left + 0.12, 2.42, right - 0.12, top - 0.12];
  const leaf: Rect = [left, 0, right, 2.32];
  part.frame([left, 2.32, right, top], front, light, front, FRAME);
  addPane(part, light, front);
  part.panel(leaf, front, WHITE, TINT.accent);
  for (const [bottom, height] of [
    [0.15, 0.6],
    [0.9, 1.25],
  ] as const) {
    for (const x of [left + 0.12, left + 0.72]) {
      const panel: Rect = [x, bottom, x + 0.46, bottom + height];
      part.frame(panel, front, inset(panel, 0.05), front + 0.03, shade(WHITE, 0.75), TINT.accent);
      part.panel(inset(panel, 0.05), front + 0.03, shade(WHITE, 1.1), TINT.accent);
    }
  }
  part.block([left + 0.62, 0, left + 0.68, 2.32], front, front + 0.02, shade(WHITE, 0.7), TINT.accent);
  part.block([left + 0.55, 0.98, left + 0.61, 1.2], front, front + 0.08, BRASS);

  // Lamp, letter box and number plate beside the door.
  part.block([0.32, 2.2, 0.48, 2.55], 0, LEDGE, BRASS);
  part.block([0.29, 2.55, 0.51, 2.62], 0, LEDGE, IRON);
  part.block([2.65, 1.15, 2.98, 1.45], 0, LEDGE - 0.02, new Color(0xd04a3a));
  part.panel([2.69, 1.35, 2.94, 1.38], LEDGE, IRON);
  part.block([2.68, 1.95, 2.96, 2.17], 0, 0.03, new Color(0x2f62a8));
  return part;
}

/** Three blocks around a corner of the building, one storey high. The corner is the origin; the walls face +X and +Z. */
export function createCorner(): MeshBuilder {
  const part = new MeshBuilder();
  const height = STOREY_HEIGHT / 4;
  for (let i = 0; i < 4; i++) {
    const [along, across] = i % 2 ? [0.24, 0.42] : [0.42, 0.24];
    part.box([-along, i * height + 0.03, -across], [0.05, (i + 1) * height - 0.03, 0.05], TRIM);
  }
  return part;
}
export const CORNER_WIDTH = 0.33;

/** The moulding along the top of a wall, `width` long and centred, with its upper edge at y = 0. */
export function createCornice(width: number, overhang: number): MeshBuilder {
  const part = new MeshBuilder();
  const end = width / 2 + overhang;
  part.block([-end, -0.14, end, 0], 0, LEDGE, TRIM);
  part.block([-end, -CORNICE_HEIGHT, end, -0.27], 0, 0.035, TRIM);
  const teeth = Math.round(width / 1.07);
  for (let i = 0; i < teeth; i++) {
    const x = ((i + 0.5) / teeth - 0.5) * width;
    part.block([x - 0.18, -0.27, x + 0.18, -0.14], 0, 0.045, TRIM);
  }
  return part;
}

/** Share of a roof unit's box that its body fills, sideways and upwards; a shadow box inside stays hidden. */
export const ROOF_UNIT_CORES: Readonly<Record<RoofUnitKind, readonly [side: number, top: number]>> = {
  chimney: [0.86, 0.8],
  aircon: [0.8, 0.92],
  // A square in a round pipe.
  vent: [0.42, 0.9],
};

/**
 * Roof units of 1 x 1 x 1 m, centred on the origin, that fill the box the bird collides with. X is the long side. The
 * tops are flat and nearly as large as the box, because the bird stands on them.
 */
export function createRoofUnit(kind: RoofUnitKind): MeshBuilder {
  const part = new MeshBuilder();
  if (kind === 'chimney') {
    part.box([-0.46, 0, -0.45], [0.46, 0.72, 0.45], BRICK);
    part.underside(-0.48, -0.48, 0.48, 0.48, 0.3, shade(BRICK, 0.8));
    part.box([-0.48, 0.3, -0.48], [0.48, 0.36, 0.48], shade(BRICK, 0.8));
    part.underside(-0.5, -0.5, 0.5, 0.5, 0.72, TRIM);
    part.box([-0.5, 0.72, -0.5], [0.5, 0.82, 0.5], TRIM);
    // Short pots carry a slab that keeps the rain out.
    for (const x of [-0.24, 0.24]) part.round([x, 0.82, 0], 0.94, 0.17, 0.14, 8, POT, null);
    part.underside(-0.46, -0.44, 0.46, 0.44, 0.94, TRIM);
    part.box([-0.46, 0.94, -0.44], [0.46, 1, 0.44], shade(TRIM, 0.92));
  } else if (kind === 'aircon') {
    part.underside(-0.5, -0.46, 0.5, 0.46, 0.1, LIGHT_METAL);
    part.box([-0.5, 0.1, -0.46], [0.5, 0.97, 0.46], LIGHT_METAL);
    for (const x of [-0.24, 0.24]) {
      part.box([x - 0.2, 0.97, -0.36], [x + 0.2, 0.985, 0.36], IRON);
      for (let i = 0; i < 4; i++) part.box([x - 0.2, 0.985, i * 0.19 - 0.33], [x + 0.2, 1, i * 0.19 - 0.25], CABLE);
    }
    part.box([-0.45, 0, -0.42], [0.45, 0.1, 0.42], IRON);
    for (const z of [-1, 1]) {
      for (let i = 0; i < 5; i++) {
        const y = 0.24 + i * 0.13;
        const [from, to] = z > 0 ? [-0.4, 0.4] : [0.4, -0.4];
        part.quad([from, y, z * 0.49], [to, y, z * 0.49], [to, y + 0.06, z * 0.49], [from, y + 0.06, z * 0.49], CABLE);
      }
    }
  } else {
    part.round([0, 0, 0], 0.6, 0.3, 0.3, 8, CABLE);
    part.round([0, 0.5, 0], 0.55, 0.3, 0.34, 8, LIGHT_METAL, null);
    part.round([0, 0.55, 0], 0.85, 0.34, 0.5, 8, LIGHT_METAL);
    part.round([0, 0.85, 0], 1, 0.5, 0.46, 8, LIGHT_METAL);
  }
  return part;
}

/** Roof units as two boxes for buildings seen from afar; heights are shares of the whole. */
export const PLAIN_ROOF_UNITS: Readonly<
  Record<RoofUnitKind, { readonly body: Color; readonly cap: Color; readonly capFrom: number; readonly capTo: number }>
> = {
  chimney: { body: BRICK, cap: TRIM, capFrom: 0.86, capTo: 1 },
  aircon: { body: LIGHT_METAL, cap: shade(CABLE, 0.6), capFrom: 0.94, capTo: 1 },
  vent: { body: CABLE, cap: LIGHT_METAL, capFrom: 0.6, capTo: 1 },
};

/** Strokes of the letters used by the shop names, on a grid 3 wide and 5 high, as [left, bottom, right, top]. */
const LETTERS: Readonly<Record<string, readonly Rect[]>> = {
  A: [[0, 0, 1, 4], [2, 0, 3, 4], [0, 4, 3, 5], [1, 2, 2, 3]],
  C: [[0, 0, 1, 5], [1, 0, 3, 1], [1, 4, 3, 5]],
  D: [[0, 0, 1, 5], [1, 0, 2.5, 1], [1, 4, 2.5, 5], [2, 1, 3, 4]],
  E: [[0, 0, 1, 5], [1, 0, 3, 1], [1, 2, 2.6, 3], [1, 4, 3, 5]],
  F: [[0, 0, 1, 5], [1, 2, 2.6, 3], [1, 4, 3, 5]],
  H: [[0, 0, 1, 5], [2, 0, 3, 5], [1, 2, 2, 3]],
  I: [[1, 0, 2, 5]],
  L: [[0, 0, 1, 5], [1, 0, 3, 1]],
  O: [[0, 0, 1, 5], [2, 0, 3, 5], [1, 0, 2, 1], [1, 4, 2, 5]],
  P: [[0, 0, 1, 5], [1, 2, 3, 3], [2, 3, 3, 4], [1, 4, 3, 5]],
  S: [[0, 0, 3, 1], [2, 1, 3, 2], [0, 2, 3, 3], [0, 3, 1, 4], [0, 4, 3, 5]],
  T: [[1, 0, 2, 4], [0, 4, 3, 5]],
};

/** Raised letters in the middle of the sign. */
export function createSignText(text: string): MeshBuilder {
  const part = new MeshBuilder();
  const cell = 0.062;
  const advance = cell * 4.4;
  const start = (SIGN[0] + SIGN[2] - (text.length * advance - cell * 1.4)) / 2;
  const bottom = (SIGN[1] + SIGN[3] - cell * 5) / 2;
  [...text].forEach((letter, i) => {
    const strokes = LETTERS[letter];
    if (!strokes) throw new Error(`No strokes for the letter ${letter}`);
    for (const [left, low, right, high] of strokes) {
      const x = start + i * advance;
      part.panel([x + left * cell, bottom + low * cell, x + right * cell, bottom + high * cell], LEDGE - 0.01, FRAME);
    }
  });
  return part;
}
