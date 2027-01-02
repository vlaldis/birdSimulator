import { Color } from 'three';
import { STREET } from '../../sim/streets';
import { WATER_LEVEL, type Bridge, type BridgeStyle, type River } from '../../sim/river';
import type { Flat, Tiles } from './flat';
import { shade } from './mesh-builder';
import { contains, edgesAlong, edgesOf, outlinesOf, type Edge } from './outline';
import { noise } from './style';

const STONE = new Color(0xe9dcc3);
const COPING = new Color(0xf7efdf);
const WET = new Color(0x8f9a7c);
const HOLE = new Color(0x2b3a40);
const IRON = new Color(0x3c4a50);

/** Of the pale stones along the top of an embankment. */
export const COPING_WIDTH = 0.5;
const COPING_HEIGHT = 0.3;
/** How far parts may stick out of what the bird collides with. */
const LIP = 0.05;
/** Recesses stay in front of the boxes that cast the shadows. */
const RECESS = 0.12;
/** Everything in the water is drawn down to here. */
const FOOT = WATER_LEVEL - 0.4;
const WET_TOP = WATER_LEVEL + 0.55;
const COURSE = (WET_TOP - COPING_HEIGHT) / 2;
const BLOCK_LENGTH = 5;
const LONG_BLOCK = 40;
/** Where a wall ends behind the deck of a bridge. */
const BEHIND_DECK = -0.3;
/** Share of the blocks with a drain. */
const DRAIN_CHANCE = 0.12;
const DRAIN = { width: 0.9, height: 0.7 };

/** An upright plane. Its frame: `u` along it, y up, and `out` towards whoever looks at it. */
class Wall {
  constructor(
    private readonly tileAt: (x: number, z: number) => Flat,
    private readonly origin: readonly [x: number, z: number],
    private readonly along: readonly [x: number, z: number],
  ) {}

  private at(u: number, y: number, out: number): [number, number, number] {
    const [x, z] = this.origin;
    const [alongX, alongZ] = this.along;
    return [x + alongX * u - alongZ * out, y, z + alongZ * u + alongX * out];
  }

  private flat(u: number): Flat {
    const [x, , z] = this.at(u, 0, 0);
    return this.tileAt(x, z);
  }

  /** From the left to the right as seen from the front. */
  panel(left: number, right: number, bottom: number, top: number, out: number, color: Color, topColor = color): void {
    this.flat((left + right) / 2).face(
      this.at(left, bottom, out), this.at(right, bottom, out), this.at(right, top, out), this.at(left, top, out), color, topColor,
    );
  }

  /** A level strip between two distances in front of the plane, whose corners may be cut. */
  level(left: number, right: number, y: number, back: number, front: number, color: Color, isUp: boolean, miter = [0, 0]): void {
    const [start, end] = miter as [number, number];
    const corners = [
      this.at(left + start * front, y, front),
      this.at(right - end * front, y, front),
      this.at(right - end * back, y, back),
      this.at(left + start * back, y, back),
    ] as const;
    const [a, b, c, d] = corners;
    if (isUp) this.flat((left + right) / 2).face(a, b, c, d, color);
    else this.flat((left + right) / 2).face(d, c, b, a, color);
  }

  /** The end of a part at `u`, seen from the left or from the right. */
  end(u: number, bottom: number, top: number, back: number, front: number, color: Color, isLeft: boolean): void {
    const [a, b, c, d] = [this.at(u, bottom, back), this.at(u, bottom, front), this.at(u, top, front), this.at(u, top, back)];
    if (isLeft) this.flat(u).face(a, b, c, d, color);
    else this.flat(u).face(b, a, d, c, color);
  }

  /** A bar with a front, a back, a top and an underside. */
  bar(left: number, right: number, bottom: number, top: number, back: number, front: number, color: Color): void {
    this.panel(left, right, bottom, top, front, color);
    this.level(left, right, top, back, front, color, true);
    this.level(left, right, bottom, back, front, shade(color, 0.7), false);
    this.flat((left + right) / 2).face(this.at(right, bottom, back), this.at(left, bottom, back), this.at(left, top, back), this.at(right, top, back), shade(color, 0.9));
  }

  /** A thin slanted bar without a thickness, seen from both sides. */
  brace(from: readonly [u: number, y: number], to: readonly [u: number, y: number], height: number, out: number, color: Color): void {
    const [a, b, c, d] = [
      this.at(from[0], from[1], out), this.at(to[0], to[1], out), this.at(to[0], to[1] + height, out), this.at(from[0], from[1] + height, out),
    ];
    this.flat(from[0]).face(a, b, c, d, color);
    this.flat(from[0]).face(b, a, d, c, color);
  }

  /** A rectangular recess; the wall around it has to leave it open. */
  recess(left: number, right: number, bottom: number, top: number, color: Color): void {
    this.panel(left, right, bottom, top, -RECESS, color);
    this.level(left, right, bottom, -RECESS, 0, STONE, true);
    this.level(left, right, top, -RECESS, 0, shade(STONE, 0.6), false);
    this.end(left, bottom, top, -RECESS, 0, shade(STONE, 0.75), false);
    this.end(right, bottom, top, -RECESS, 0, shade(STONE, 0.75), true);
  }
}

/** The side of an outline seen from its inside, as one sees an embankment from the water. */
const innerWall = (tileAt: (x: number, z: number) => Flat, { from, length, along }: Edge) =>
  new Wall(tileAt, [from[0] + along[0] * length, from[1] + along[1] * length], [-along[0], -along[1]]);

/** Stone walls along every shore, which `tileAt` adds to the mesh for their place. */
export function addEmbankments({ water, bridges }: River, tileAt: (x: number, z: number) => Flat): void {
  const decks = bridges.map(({ deck }) => deck);
  for (const outline of outlinesOf(water)) {
    for (const side of edgesAlong(outline)) {
      const wall = innerWall(tileAt, side);
      const { length, from, along, out } = side;
      const axis = along[0] ? 'x' : 'z';
      const index = along[0] ? 0 : 1;
      const start = from[index] + along[index] * length;
      /** From the left end of the wall, as the wall measures it. */
      const cuts = edgesOf(decks, axis).map((edge) => (start - edge) * along[index]).filter((u) => u > 0.01 && u < length - 0.01);
      // Blocks are long where the shore is, outside the city, and far from everything.
      const isFar = length > 300 || from[0] > 300;
      const stops = [0, ...cuts.sort((a, b) => a - b), length];
      const isTunnel = along[0] !== 0 && length < 20 && from[1] < -100;
      for (let i = 1; i < stops.length; i++) {
        const [left, right] = [stops[i - 1]!, stops[i]!];
        if (right - left < 0.01) continue;
        const middle = [0, 1].map((a) => from[a]! + along[a]! * (length - (left + right) / 2) - out[a]! * 0.1) as [number, number];
        const isCovered = decks.some((deck) => contains(deck, ...middle));
        const pieces = Math.max(1, Math.round((right - left) / (isFar ? LONG_BLOCK : BLOCK_LENGTH)));
        for (let piece = 0; piece < pieces; piece++) {
          const a = left + ((right - left) * piece) / pieces;
          const b = left + ((right - left) * (piece + 1)) / pieces;
          const seed = [Math.round(middle[0] + a * 3), Math.round(middle[1] + b * 7)] as const;
          const tone = (course: number) => shade(STONE, 0.86 + 0.14 * noise(seed[0], seed[1], course));
          if (isTunnel) addTunnel(wall, a, b, length);
          else {
            const hasDrain = !isCovered && !isFar && noise(seed[0], seed[1], 9) < DRAIN_CHANCE;
            addBlock(wall, a, b, isCovered ? BEHIND_DECK : 0, tone, hasDrain);
          }
          if (isCovered) continue;
          // At an inner corner of the shore the coping is cut the other way than at an outer one.
          const miter = [
            a === 0 ? (side.isInnerEnd ? -1 : 1) : 0,
            b === length ? (side.isInnerStart ? -1 : 1) : 0,
          ];
          wall.level(a, b, 0, -COPING_WIDTH, LIP, COPING, true, miter);
          wall.panel(a + miter[0]! * LIP, b - miter[1]! * LIP, -COPING_HEIGHT, 0, LIP, shade(COPING, 0.97));
          wall.level(a, b, -COPING_HEIGHT, 0, LIP, shade(STONE, 0.6), false, miter);
        }
      }
    }
  }
}

function addBlock(wall: Wall, left: number, right: number, top: number, tone: (course: number) => Color, hasDrain: boolean): void {
  wall.panel(left, right, FOOT, WATER_LEVEL, 0, shade(WET, 0.7));
  wall.panel(left, right, WATER_LEVEL, WET_TOP, 0, WET, shade(WET, 1.25));
  const joint = WET_TOP - COURSE;
  wall.panel(left, right, joint, top, 0, tone(0));
  if (!hasDrain) {
    wall.panel(left, right, WET_TOP, joint, 0, tone(1));
    return;
  }
  const from = (left + right - DRAIN.width) / 2;
  const to = from + DRAIN.width;
  const [low, high] = [WET_TOP + 0.25, WET_TOP + 0.25 + DRAIN.height];
  wall.panel(left, from, WET_TOP, joint, 0, tone(1));
  wall.panel(to, right, WET_TOP, joint, 0, tone(1));
  wall.panel(from, to, WET_TOP, low, 0, shade(WET, 1.1));
  wall.panel(from, to, high, joint, 0, tone(1));
  wall.recess(from, to, low, high, HOLE);
}

/** One of the pieces of the wall out of which the river comes: a dark opening behind a grating. */
function addTunnel(wall: Wall, left: number, right: number, length: number): void {
  const [from, to] = [Math.max(left, 1.2), Math.min(right, length - 1.2)];
  const top = -0.75;
  if (left < from) wall.panel(left, from, FOOT, 0, 0, shade(STONE, 0.95));
  if (right > to) wall.panel(to, right, FOOT, 0, 0, shade(STONE, 0.95));
  wall.panel(from, to, top, 0, 0, COPING);
  wall.panel(from, to, FOOT, top, -RECESS, shade(HOLE, 0.5), HOLE);
  wall.level(from, to, top, -RECESS, 0, shade(STONE, 0.5), false);
  if (left < from) wall.end(from, FOOT, top, -RECESS, 0, shade(STONE, 0.6), false);
  if (right > to) wall.end(to, FOOT, top, -RECESS, 0, shade(STONE, 0.6), true);
  const bars = Math.round((to - from) / 0.8);
  for (let i = 1; i < bars; i++) {
    const at = from + ((to - from) * i) / bars;
    wall.panel(at - 0.05, at + 0.05, FOOT, top, -0.02, IRON);
  }
}

const RAILING_HEIGHT = 1;
const RAIL = 0.06;
/** Middle of a railing, measured from the side of the deck. */
const RAILING_INSET = 0.12;

interface Look {
  readonly side: Color;
  readonly accent: Color;
  readonly rail: Color;
  readonly under: Color;
}
const look = (side: number, accent: number, rail: number, under: number): Look => ({
  side: new Color(side), accent: new Color(accent), rail: new Color(rail), under: new Color(under),
});
/** Neighbours of one style take turns. */
const LOOKS: Readonly<Record<BridgeStyle, readonly Look[]>> = {
  stone: [look(0xe3c592, 0xf6e7c6, 0xf6e7c6, 0xe6cfa4)],
  concrete: [look(0xe4e2da, 0xf0b53c, 0x4b6a86, 0xbdbbb4), look(0xe4e2da, 0xe2604a, 0x3c5f46, 0xbdbbb4)],
  steel: [look(0x2f8f83, 0x46b3a4, 0x2f8f83, 0x5fa89e), look(0xc9473a, 0xe0705f, 0xc9473a, 0xd07a6c)],
  harbour: [look(0x2f5f9a, 0xf7f3e8, 0xf7f3e8, 0x6f8499), look(0xf7f3e8, 0xd9523f, 0xd9523f, 0x8f9aa0)],
};

export function addBridges({ bridges }: River, tiles: Tiles): void {
  const used = new Map<BridgeStyle, number>();
  const tileAt = (x: number, z: number) => tiles.at(x, z);
  for (const bridge of bridges) {
    const turn = used.get(bridge.style) ?? 0;
    used.set(bridge.style, turn + 1);
    const looks = LOOKS[bridge.style];
    addBridge(bridge, looks[turn % looks.length]!, tileAt);
  }
}

function addBridge({ along, style, deck, solids }: Bridge, { side, accent, rail, under }: Look, tileAt: (x: number, z: number) => Flat): void {
  const length = along === 'x' ? deck.width : deck.depth;
  const base = deck.base!;
  const panels = Math.round(length / 2);
  const at = (i: number) => (length * i) / panels;
  for (const direction of [1, -1]) {
    // From the left end as seen from beside the bridge.
    const out = along === 'x' ? ([0, direction] as const) : ([direction, 0] as const);
    const right = [out[1], -out[0]] as const;
    const origin = [0, 1].map(
      (axis) => [deck.x, deck.z][axis]! + (out[axis]! * STREET) / 2 - (right[axis]! * length) / 2,
    ) as [number, number];
    const wall = new Wall(tileAt, origin, right);
    // The underside, one half from each side, with beams across.
    for (let i = 0; i < panels; i++) {
      wall.level(at(i), at(i + 1), base, -STREET / 2, 0, i % 2 ? under : shade(under, 0.84), false);
    }
    if (style !== 'stone') wall.level(0, length, 0, -0.3, 0, shade(COPING, 0.96), true);

    if (style === 'stone') {
      for (let i = 0; i < length; i++) wall.panel(i, i + 1, base, 0, 0, shade(side, i % 2 ? 1 : 0.88));
    } else if (style === 'concrete') {
      wall.panel(0, length, -0.17, 0, 0, side);
      wall.panel(0, length, -0.33, -0.17, 0, accent);
      wall.panel(0, length, base, -0.33, 0, shade(side, 0.9));
    } else if (style === 'steel') {
      // The web of a beam between its flanges.
      for (const [bottom, top] of [[-0.1, 0], [base, base + 0.1]] as const) {
        wall.panel(0, length, bottom, top, LIP, accent);
        wall.level(0, length, top, -RECESS, LIP, accent, true);
        wall.level(0, length, bottom, -RECESS, LIP, shade(side, 0.7), false);
      }
      wall.panel(0, length, base + 0.1, -0.1, -RECESS, shade(side, 0.9));
      for (let i = 0; i <= panels; i++) {
        const u = Math.min(Math.max(at(i), 0.05), length - 0.05);
        wall.panel(u - 0.05, u + 0.05, base + 0.1, -0.1, 0, accent);
      }
    } else {
      wall.panel(0, length, -0.14, 0, 0, accent);
      wall.panel(0, length, base, -0.14, 0, side);
    }

    if (style === 'stone') continue;
    const middle = -RAILING_INSET;
    const [back, front] = [middle - RAIL / 2, middle + RAIL / 2];
    const levels = style === 'harbour' ? [0.4, 0.7, RAILING_HEIGHT] : style === 'steel' ? [0.15, RAILING_HEIGHT] : [0.5, RAILING_HEIGHT];
    for (const top of levels) wall.bar(0, length, top - RAIL, top, back, front, rail);
    for (let i = 0; i <= panels; i++) {
      const u = Math.min(Math.max(at(i), RAIL / 2), length - RAIL / 2);
      wall.panel(u - RAIL / 2, u + RAIL / 2, 0, RAILING_HEIGHT - RAIL, front, rail);
      wall.end(u - RAIL / 2, 0, RAILING_HEIGHT - RAIL, back, front, rail, true);
      wall.end(u + RAIL / 2, 0, RAILING_HEIGHT - RAIL, back, front, rail, false);
      wall.brace([u + RAIL / 2, 0], [u - RAIL / 2, 0], RAILING_HEIGHT - RAIL, back, rail);
      if (style !== 'steel' || i === panels) continue;
      wall.brace([at(i), 0.15], [at(i + 1), RAILING_HEIGHT - 2 * RAIL], RAIL, middle, accent);
      wall.brace([at(i), RAILING_HEIGHT - 2 * RAIL], [at(i + 1), 0.15], RAIL, middle, accent);
    }
  }

  for (const { x, z, width, depth, height, base: bottom = 0 } of solids) {
    const isPier = bottom < WATER_LEVEL;
    /** The four sides, each from its left end. */
    const sides = [
      [[x - width / 2, z + depth / 2], [1, 0], width],
      [[x + width / 2, z + depth / 2], [0, -1], depth],
      [[x + width / 2, z - depth / 2], [-1, 0], width],
      [[x - width / 2, z - depth / 2], [0, 1], depth],
    ] as const;
    for (const [origin, direction, size] of sides) {
      const wall = new Wall(tileAt, origin, direction);
      if (isPier) {
        const bands = style === 'harbour' ? [side, accent, side] : [side, shade(side, 0.88), side];
        const step = (height - 0.25 - WET_TOP) / bands.length;
        bands.forEach((color, i) => wall.panel(0, size, WET_TOP + i * step, WET_TOP + (i + 1) * step, 0, color));
        wall.panel(0, size, WATER_LEVEL, WET_TOP, 0, WET, shade(WET, 1.25));
        wall.panel(0, size, FOOT, WATER_LEVEL, 0, shade(WET, 0.7));
        wall.panel(-LIP, size + LIP, height - 0.25, height, LIP, accent);
        wall.level(0, size, height - 0.25, 0, LIP, shade(accent, 0.6), false, [-1, -1]);
      } else {
        const cap = height - 0.15;
        const stones = Math.max(1, Math.round(size / 2));
        for (let i = 0; i < stones; i++) wall.panel((size * i) / stones, (size * (i + 1)) / stones, bottom, cap, 0, shade(side, i % 2 ? 1 : 0.93));
        wall.panel(-LIP, size + LIP, cap, height, LIP, accent);
        wall.level(0, size, cap, 0, LIP, shade(accent, 0.6), false, [-1, -1]);
      }
    }
    if (!isPier) new Wall(tileAt, [x - width / 2 - LIP, z + depth / 2 + LIP], [1, 0]).level(0, width + 2 * LIP, height, -depth - 2 * LIP, 0, accent, true);
  }
}
