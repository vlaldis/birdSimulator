import * as THREE from 'three';
import { OPTION } from './looks';

/** Height in metres of the body drawn here, with hair. The shader scales it to the height of the person. */
export const MODEL_HEIGHT = 1.8;

/** What a vertex moves with. Limbs are left, then right, each from the body outwards; the shader counts on the order. */
export const JOINT = {
  body: 0,
  head: 1,
  upperArms: [2, 4],
  forearms: [3, 5],
  thighs: [6, 9],
  shins: [7, 10],
  feet: [8, 11],
} as const;

/** What gives a vertex its colour. */
export const PAINT = {
  skin: 0,
  hair: 1,
  top: 2,
  bottom: 3,
  shoes: 4,
  accent: 5,
  /** Sleeve or bare arm. */
  forearm: 6,
  /** Trouser leg or bare leg. */
  shin: 7,
  /** The front, which an open jacket shows. */
  chest: 8,
  /** In the simple version hair, headwear and a bald head are the same part. */
  headTop: 9,
  white: 10,
  dark: 11,
  poop: 12,
  poopCentre: 13,
  paper: 14,
} as const;

/** Values outside the bits of `OPTION`, for parts that everyone has or that come and go. */
export const ALWAYS = 0;
/** A newspaper, which the shader also shrinks to a phone. Only for people who sit. */
export const READING = 29;
export const SPLAT = 30;
export const SHOUT = 31;

type Point = readonly [x: number, y: number, z: number];
type Ring = readonly Point[];

interface Part {
  joint: number;
  option?: number;
  paint: number;
  /** Where the part shrinks to while it is not shown. */
  pivot?: Point;
  /** Brightness. */
  shade?: number;
}

/** Collects flat triangles. Limbs hang down from their joint at the origin; people face -Z. */
class PersonBuilder {
  private readonly positions: number[] = [];
  private readonly parts: number[] = [];
  private readonly pivots: number[] = [];

  triangle(part: Part, a: Point, b: Point, c: Point): void {
    const { joint, option = ALWAYS, paint, pivot = [0, 0, 0], shade = 1 } = part;
    // Neighbouring facets differ slightly, like those of the birds.
    const varied = shade * (0.95 + 0.1 * ((this.positions.length * 0.0687) % 1));
    for (const point of [a, b, c]) {
      this.positions.push(...point);
      this.parts.push(joint, option, paint, varied);
      this.pivots.push(...pivot);
    }
  }

  /** Corners counter-clockwise seen from outside. */
  quad(part: Part, a: Point, b: Point, c: Point, d: Point): void {
    this.triangle(part, a, b, c);
    this.triangle(part, a, c, d);
  }

  /** Skin between rings ordered from the bottom up. `paintAt` may give a facet another paint. */
  loft(part: Part, rings: readonly Ring[], paintAt?: (band: number, segment: number) => number): void {
    for (let band = 0; band + 1 < rings.length; band++) {
      const low = rings[band]!;
      const high = rings[band + 1]!;
      low.forEach((point, i) => {
        const next = (i + 1) % low.length;
        const painted = paintAt ? { ...part, paint: paintAt(band, i) } : part;
        this.quad(painted, point, low[next]!, high[next]!, high[i]!);
      });
    }
  }

  cap(part: Part, ring: Ring, facing: 'up' | 'down'): void {
    for (let i = 2; i < ring.length; i++) {
      if (facing === 'up') this.triangle(part, ring[0]!, ring[i - 1]!, ring[i]!);
      else this.triangle(part, ring[0]!, ring[i]!, ring[i - 1]!);
    }
  }

  /** Closes a ring with a point above it. */
  tip(part: Part, ring: Ring, top: Point): void {
    ring.forEach((point, i) => this.triangle(part, point, ring[(i + 1) % ring.length]!, top));
  }

  /** An upright octahedron. */
  blob(part: Part, [x, y, z]: Point, width: number, height: number): void {
    const middle = ring(y, width, width, 4, { x, z, turn: 0 });
    this.tip(part, middle, [x, y + height, z]);
    middle.forEach((point, i) => this.triangle(part, middle[(i + 1) % 4]!, point, [x, y - height, z]));
  }

  build(): THREE.InstancedBufferGeometry {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('part', new THREE.Float32BufferAttribute(this.parts, 4));
    geometry.setAttribute('pivot', new THREE.Float32BufferAttribute(this.pivots, 3));
    geometry.computeVertexNormals();
    return geometry;
  }
}

interface RingOptions {
  x?: number;
  z?: number;
  /** In segments; 0.5 turns a facet to the front. */
  turn?: number;
}

/** Counter-clockwise seen from above. With 8 segments and the usual turn, facet 1 faces the front and 5 the back. */
const ring = (y: number, width: number, depth: number, segments: number, { x = 0, z = 0, turn = 0.5 }: RingOptions = {}): Ring =>
  Array.from({ length: segments }, (_, i): Point => {
    const angle = ((i + turn) / segments) * 2 * Math.PI;
    return [x + Math.cos(angle) * width, y, z - Math.sin(angle) * depth];
  });

const FRONT = 1;
const HEAD_WIDTH = 0.113;
const HEAD_DEPTH = 0.126;

interface Shell {
  /** How far outside the head it lies. */
  grow: number;
  /** Heights of the lower edge. */
  front: number;
  side: number;
  back: number;
  top: number;
}

/** Something that covers the head from above: hair, a hat, a scarf. */
function addShell(mesh: PersonBuilder, part: Part, { grow, front, side, back, top }: Shell): void {
  const edge = ring(0, HEAD_WIDTH + grow, HEAD_DEPTH + grow, 8, { z: 0.005 }).map(([x, , z]): Point => {
    const forward = -z / HEAD_DEPTH;
    const y = THREE.MathUtils.lerp(side, forward > 0 ? front : back, Math.min(1, Math.abs(forward) * 1.1));
    // The head narrows upwards, so a high edge lies further in.
    const narrow = y > 0.22 ? 0.95 : 1;
    return [x * narrow, y, z * narrow];
  });
  const shoulder = ring(0.285, 0.098 + grow, 0.112 + grow, 8, { z: 0.005 });
  mesh.loft(part, [edge, shoulder]);
  mesh.tip(part, shoulder, [0, top, 0.01]);
}

function addBox(mesh: PersonBuilder, part: Part, [x0, y0, z0]: Point, [x1, y1, z1]: Point, taper: number): void {
  const level = (y: number, by: number): Ring => [
    [x1 - by, y, z0 + by],
    [x0 + by, y, z0 + by],
    [x0 + by, y, z1 - by],
    [x1 - by, y, z1 - by],
  ];
  const rings = [level(y0, 0), level(y1, taper)];
  mesh.loft(part, rings);
  mesh.cap(part, rings[1]!, 'up');
  mesh.cap(part, rings[0]!, 'down');
}

function addFace(mesh: PersonBuilder): void {
  const { head } = JOINT;
  const patch = (paint: number, x: number, y: number, z: number, width: number, height: number, tilt = 0, option = ALWAYS) =>
    mesh.quad(
      { joint: head, paint, option, pivot: [x, y, -0.1] },
      [x + width / 2, y - height / 2 + tilt, z],
      [x - width / 2, y - height / 2 - tilt, z],
      [x - width / 2, y + height / 2 - tilt, z],
      [x + width / 2, y + height / 2 + tilt, z],
    );
  for (const side of [-1, 1]) {
    patch(PAINT.white, side * 0.046, 0.187, -0.1215, 0.046, 0.058);
    patch(PAINT.dark, side * 0.043, 0.187, -0.123, 0.024, 0.036);
    patch(PAINT.hair, side * 0.047, 0.236, -0.123, 0.05, 0.013, -side * 0.004);
  }
  patch(PAINT.dark, 0, 0.09, -0.1195, 0.05, 0.01);
  patch(PAINT.dark, 0, 0.088, -0.126, 0.062, 0.062, 0, SHOUT);
  const nose: Ring = [
    [0.02, 0.128, -0.112],
    [-0.02, 0.128, -0.112],
    [0, 0.19, -0.113],
  ];
  mesh.tip({ joint: head, paint: PAINT.skin, shade: 0.93 }, nose, [0, 0.136, -0.158]);
}

function addHeadwear(mesh: PersonBuilder): void {
  const { head } = JOINT;
  const hair = { joint: head, option: OPTION.hair, paint: PAINT.hair };
  addShell(mesh, hair, { grow: 0.013, front: 0.262, side: 0.15, back: 0.06, top: 0.345 });
  const mane = [ring(-0.13, 0.105, 0.035, 6, { z: 0.1 }), ring(0.2, 0.124, 0.07, 6, { z: 0.066 })];
  mesh.loft({ ...hair, option: OPTION.longHair }, mane);
  mesh.cap({ ...hair, option: OPTION.longHair }, mane[0]!, 'down');
  mesh.blob({ ...hair, option: OPTION.bun }, [0, 0.345, 0.07], 0.07, 0.065);
  addShell(mesh, { ...hair, option: OPTION.curls }, { grow: 0.056, front: 0.262, side: 0.1, back: 0.03, top: 0.405 });

  const hat = { joint: head, option: OPTION.crown, paint: PAINT.accent };
  addShell(mesh, hat, { grow: 0.025, front: 0.248, side: 0.228, back: 0.2, top: 0.37 });
  const visor = { ...hat, option: OPTION.visor };
  mesh.quad({ ...visor, shade: 0.8 }, [-0.085, 0.25, -0.1], [0.085, 0.25, -0.1], [0.06, 0.24, -0.235], [-0.06, 0.24, -0.235]);
  mesh.quad(visor, [0.085, 0.254, -0.1], [-0.085, 0.254, -0.1], [-0.06, 0.244, -0.235], [0.06, 0.244, -0.235]);
  mesh.blob({ ...hat, option: OPTION.bobble, paint: PAINT.white }, [0, 0.4, 0.01], 0.045, 0.045);
  const outer = ring(0.228, 0.245, 0.262, 8);
  const inner = ring(0.255, 0.12, 0.132, 8);
  const brim = { ...hat, option: OPTION.brim };
  mesh.loft(brim, [outer, inner]);
  // The same seen from below.
  mesh.cap({ ...brim, shade: 0.75 }, outer, 'down');

  const scarf = { ...hat, option: OPTION.headscarf };
  addShell(mesh, scarf, { grow: 0.018, front: 0.27, side: 0.06, back: 0.02, top: 0.35 });
  mesh.loft(scarf, [ring(-0.075, 0.15, 0.13, 8), ring(0.05, 0.098, 0.108, 8, { z: -0.008 })]);

  const beard = { joint: head, option: OPTION.beard, paint: PAINT.hair };
  const jaw: Ring = [
    [0.1, 0.13, -0.045],
    [0.062, 0.1, -0.126],
    [-0.062, 0.1, -0.126],
    [-0.1, 0.13, -0.045],
  ];
  for (let i = 0; i < 3; i++) mesh.triangle(beard, jaw[i]!, [0, -0.005, -0.1], jaw[i + 1]!);
  mesh.quad(beard, [0.035, 0.112, -0.127], [-0.035, 0.112, -0.127], [-0.02, 0.126, -0.134], [0.02, 0.126, -0.134]);
}

/** Outline of a shoe, from the ankle, which is 8 cm above the ground. */
const shoe = (y: number, width: number, heel: number, toe: number): Ring => [
  [width * 0.8, y, heel],
  [width, y, toe * 0.55],
  [width * 0.5, y, toe],
  [-width * 0.5, y, toe],
  [-width, y, toe * 0.55],
  [-width * 0.8, y, heel],
];

/** For the splat cam and for a bird that walks between the feet. */
export function createNearPerson(): THREE.InstancedBufferGeometry {
  const mesh = new PersonBuilder();
  const { body, head } = JOINT;

  const torso = [
    ring(0.79, 0.135, 0.1, 8),
    ring(0.94, 0.148, 0.108, 8),
    ring(1.19, 0.162, 0.118, 8, { z: -0.004 }),
    ring(1.36, 0.19, 0.1, 8),
    ring(1.445, 0.075, 0.068, 8),
  ];
  mesh.loft({ joint: body, paint: PAINT.top }, torso, (band, segment) => {
    if (band === 0) return PAINT.bottom;
    return segment === FRONT ? PAINT.chest : PAINT.top;
  });
  mesh.cap({ joint: body, paint: PAINT.bottom, shade: 0.7 }, torso[0]!, 'down');

  const skin = { joint: head, paint: PAINT.skin };
  mesh.loft({ ...skin, shade: 0.88 }, [ring(-0.02, 0.058, 0.056, 6, { z: 0.01 }), ring(0.07, 0.052, 0.052, 6, { z: 0.01 })]);
  const skull = [
    ring(0.025, 0.055, 0.06, 8, { z: -0.03 }),
    ring(0.09, 0.098, 0.11, 8, { z: -0.012 }),
    ring(0.2, HEAD_WIDTH, HEAD_DEPTH, 8),
    ring(0.285, 0.098, 0.112, 8, { z: 0.005 }),
  ];
  mesh.loft(skin, skull);
  mesh.cap({ ...skin, shade: 0.85 }, skull[0]!, 'down');
  mesh.tip(skin, skull[3]!, [0, 0.325, 0.01]);
  addFace(mesh);
  addHeadwear(mesh);

  for (const side of [0, 1]) {
    mesh.loft({ joint: JOINT.upperArms[side]!, paint: PAINT.top }, [ring(-0.28, 0.046, 0.046, 6), ring(0.035, 0.06, 0.064, 6)]);
    const forearm = { joint: JOINT.forearms[side]!, paint: PAINT.forearm };
    const elbow = ring(0, 0.044, 0.044, 6);
    mesh.loft(forearm, [ring(-0.24, 0.035, 0.035, 6), elbow]);
    mesh.tip(forearm, elbow, [0, 0.035, 0]);
    mesh.blob({ ...forearm, paint: PAINT.skin }, [0, -0.285, 0], 0.048, 0.07);

    mesh.loft({ joint: JOINT.thighs[side]!, paint: PAINT.bottom }, [ring(-0.42, 0.06, 0.064, 6), ring(0.02, 0.08, 0.092, 6)]);
    const shin = { joint: JOINT.shins[side]!, paint: PAINT.shin };
    const knee = ring(0.01, 0.058, 0.062, 6);
    mesh.loft(shin, [ring(-0.39, 0.046, 0.05, 6), knee]);
    mesh.tip(shin, knee, [0, 0.04, 0]);

    const foot = { joint: JOINT.feet[side]!, paint: PAINT.shoes };
    const shoes = [shoe(-0.08, 0.05, 0.075, -0.18), shoe(-0.05, 0.053, 0.08, -0.185), shoe(0.025, 0.046, 0.052, -0.05)];
    mesh.loft(foot, shoes, (band) => (band === 0 ? PAINT.white : PAINT.shoes));
    mesh.cap({ ...foot, paint: PAINT.dark }, shoes[0]!, 'down');
  }

  const skirt = { joint: body, option: OPTION.skirt, paint: PAINT.bottom, pivot: [0, 0.9, 0] as const };
  mesh.loft(skirt, [ring(0.53, 0.225, 0.235, 8), ring(0.95, 0.152, 0.113, 8)]);
  mesh.cap({ ...skirt, shade: 0.55 }, ring(0.56, 0.215, 0.225, 6), 'down');
  const bag = { joint: body, paint: PAINT.accent };
  addBox(mesh, { ...bag, option: OPTION.backpack, pivot: [0, 1.2, 0] }, [-0.13, 0.98, 0.07], [0.13, 1.4, 0.25], 0.035);
  addBox(mesh, { ...bag, option: OPTION.handbag, pivot: [0.15, 1, 0] }, [0.165, 0.72, -0.13], [0.24, 0.92, 0.13], 0.015);

  addSplat(mesh);
  addNewspaper(mesh);
  return mesh.build();
}

/** Two pages with a picture and a headline on the outside, held in front of the chest. */
function addNewspaper(mesh: PersonBuilder): void {
  const part = { joint: JOINT.body, option: READING, paint: PAINT.paper, pivot: [0, 1.13, -0.33] as const };
  const at = (x: number, y: number, out = 0): Point => [x, y, -0.27 - (y - 0.99) * 0.35 - 0.05 * (1 - Math.abs(x) / 0.21) - out];
  for (const side of [-1, 1]) {
    mesh.quad({ ...part, shade: side < 0 ? 1 : 0.9 }, at(Math.max(side * 0.21, 0), 0.99), at(Math.min(side * 0.21, 0), 0.99), at(Math.min(side * 0.21, 0), 1.28), at(Math.max(side * 0.21, 0), 1.28));
  }
  const print = { ...part, paint: PAINT.dark };
  mesh.quad(print, at(0.18, 1.21, 0.004), at(0.03, 1.21, 0.004), at(0.03, 1.25, 0.004), at(0.18, 1.25, 0.004));
  mesh.quad(print, at(-0.04, 1.08, 0.004), at(-0.17, 1.08, 0.004), at(-0.17, 1.22, 0.004), at(-0.04, 1.22, 0.004));
}

/** A splash on the crown with drips down the head, and another over a shoulder. The shader lifts it onto headwear. */
function addSplat(mesh: PersonBuilder): void {
  const part = { joint: JOINT.head, option: SPLAT, paint: PAINT.poop, pivot: [0, 0.33, 0] as const };
  const inner = ring(0.34, 0.09, 0.098, 8);
  const drips = ring(0, 0.16, 0.172, 8).map(([x, , z], i): Point => [x, [0.15, 0.25, 0.19, 0.265][i % 4]!, z]);
  mesh.loft(part, [drips, inner]);
  mesh.tip({ ...part, paint: PAINT.poopCentre }, inner, [0, 0.372, 0.01]);

  const around: Ring = [
    [0.215, 1.375, 0.03],
    [0.2, 1.37, -0.06],
    [0.14, 1.24, -0.129],
    [0.09, 1.34, -0.118],
    [0.035, 1.13, -0.13],
    [0.02, 1.38, -0.1],
    [0.05, 1.44, 0.06],
    [0.14, 1.4, 0.11],
  ];
  mesh.tip({ ...part, joint: JOINT.body, pivot: [0.08, 1.35, 0] }, around, [0.1, 1.462, 0.005]);
}

/** For people further away: the same outline from far fewer triangles. */
export function createFarPerson(): THREE.InstancedBufferGeometry {
  const mesh = new PersonBuilder();
  const { body, head } = JOINT;

  const torso = [ring(0.79, 0.19, 0.135, 4), ring(0.95, 0.2, 0.14, 4), ring(1.42, 0.25, 0.125, 4)];
  mesh.loft({ joint: body, paint: PAINT.top }, torso, (band) => (band === 0 ? PAINT.bottom : PAINT.top));
  mesh.cap({ joint: body, paint: PAINT.top }, torso[2]!, 'up');
  mesh.loft({ joint: head, paint: PAINT.skin }, [ring(0, 0.115, 0.125, 4, { z: -0.01 }), ring(0.24, 0.14, 0.155, 4)]);
  const headTop = { joint: head, paint: PAINT.headTop };
  const crown = ring(0.335, 0.11, 0.12, 4);
  mesh.loft(headTop, [ring(0.2, 0.16, 0.175, 4), crown]);
  mesh.cap(headTop, crown, 'up');
  // Seen only from behind.
  mesh.quad({ ...headTop, option: OPTION.longHair }, [-0.11, -0.12, 0.13], [0.11, -0.12, 0.13], [0.12, 0.25, 0.135], [-0.12, 0.25, 0.135]);
  mesh.cap({ ...headTop, option: OPTION.brim }, ring(0.26, 0.3, 0.32, 4), 'up');

  for (const side of [0, 1]) {
    mesh.loft({ joint: JOINT.upperArms[side]!, paint: PAINT.top }, [ring(-0.27, 0.055, 0.055, 3), ring(0.03, 0.07, 0.07, 3)]);
    mesh.loft({ joint: JOINT.forearms[side]!, paint: PAINT.forearm }, [ring(-0.33, 0.05, 0.05, 3), ring(0.02, 0.052, 0.052, 3)]);
    mesh.loft({ joint: JOINT.thighs[side]!, paint: PAINT.bottom }, [ring(-0.42, 0.07, 0.075, 3), ring(0.02, 0.095, 0.1, 3)]);
    mesh.loft({ joint: JOINT.shins[side]!, paint: PAINT.shin }, [ring(-0.42, 0.058, 0.062, 3), ring(0.02, 0.07, 0.075, 3)]);
    const sole: Ring = [
      [0.065, -0.08, 0.06],
      [0, -0.08, -0.2],
      [-0.065, -0.08, 0.06],
    ];
    mesh.tip({ joint: JOINT.feet[side]!, paint: PAINT.shoes }, sole, [0, 0.05, 0.01]);
  }

  const skirt = { joint: body, option: OPTION.skirt, paint: PAINT.bottom, pivot: [0, 0.9, 0] as const };
  mesh.loft(skirt, [ring(0.53, 0.3, 0.3, 4), ring(0.96, 0.205, 0.145, 4)]);
  const pack = { joint: body, option: OPTION.backpack, paint: PAINT.accent, pivot: [0, 1.2, 0] as const };
  mesh.quad(pack, [-0.13, 1, 0.24], [0.13, 1, 0.24], [0.11, 1.38, 0.22], [-0.11, 1.38, 0.22]);
  mesh.quad(pack, [-0.11, 1.38, 0.22], [0.11, 1.38, 0.22], [0.11, 1.38, 0.08], [-0.11, 1.38, 0.08]);
  // Larger than in the near version, so that dirty people can be told from above.
  const splat = { joint: head, option: SPLAT, paint: PAINT.poop, pivot: [0, 0.33, 0] as const };
  mesh.tip(splat, ring(0.25, 0.215, 0.23, 4), [0, 0.45, 0]);
  return mesh.build();
}
