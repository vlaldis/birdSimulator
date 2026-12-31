import * as THREE from 'three';
import { addFeather, FacetBuilder, facetHeight, sectionRing, type Point, type Section } from './geometry';
import { advanceFlap, createPose, poseBird, type BirdMotion, type BirdPose } from './pose';
import type { BirdSpecies } from './species';

export interface BirdModel {
  /** Faces -Z, origin at the body centre. The caller sets position and yaw only. */
  object: THREE.Group;
  applyPose(pose: BirdPose): void;
  /** Advances the flapping and poses the bird. */
  update(motion: BirdMotion, dt: number): void;
}

const SEGMENTS = 12;

const lerp = THREE.MathUtils.lerp;
const mix = (a: THREE.Color, b: THREE.Color, amount: number) => a.clone().lerp(b, amount);

type Palette = Record<keyof BirdSpecies['colors'], THREE.Color>;

export function createBird(species: BirdSpecies): BirdModel {
  const palette = Object.fromEntries(
    Object.entries(species.colors).map(([name, hex]) => [name, new THREE.Color(hex)]),
  ) as Palette;
  const { bodyLength, bodyWidth, wingChord, innerWing } = species.proportions;
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const joint = (parent: THREE.Object3D, geometry: THREE.BufferGeometry, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };

  const object = new THREE.Group();
  const body = new THREE.Group();
  body.rotation.order = 'YXZ';
  object.add(body);
  joint(body, bodyGeometry(species, palette), 0, 0, 0);
  joint(body, legsGeometry(species, palette), 0, 0, 0);
  const head = joint(body, headGeometry(species, palette), 0, 0.09 * bodyWidth, -0.43 * bodyLength);
  const tail = joint(body, tailGeometry(species, palette), 0, 0.08 * bodyWidth, 0.42 * bodyLength);

  const armGeometry = innerWingGeometry(species, palette);
  const handGeometry = outerWingGeometry(species, palette);
  const shoulderGeometry = scapularGeometry(species, palette);
  const wings = [1, -1].map((side) => {
    // The left wing is the right one in a mirrored frame, so both take the same angles.
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.27 * bodyWidth, 0.24 * bodyWidth, -0.16 * bodyLength);
    shoulder.scale.x = side;
    body.add(shoulder);
    const arm = joint(shoulder, armGeometry, 0, 0, 0);
    const scapulars = joint(shoulder, shoulderGeometry, 0, 0, 0);
    const hand = joint(arm, handGeometry, innerWing, 0, -0.16 * wingChord);
    // Sweep within the wing plane first, then flap.
    arm.rotation.order = 'ZYX';
    hand.rotation.order = 'ZYX';
    return { arm, hand, scapulars };
  });

  const applyPose = (pose: BirdPose) => {
    body.rotation.x = pose.pitch;
    body.rotation.z = -pose.bank;
    head.rotation.set(0, -pose.headYaw, -pose.headRoll);
    tail.rotation.set(-pose.tailPitch, pose.tailYaw, 0);
    tail.scale.x = pose.tailSpread;
    for (const { arm, hand, scapulars } of wings) {
      arm.rotation.set(0, -0.25 * pose.wingSweep, pose.innerWing);
      hand.rotation.set(0, -0.75 * pose.wingSweep, pose.outerWing);
      // Half-way between the body and the wing.
      scapulars.rotation.z = pose.innerWing / 2;
    }
  };

  const pose = createPose();
  applyPose(pose);
  // Parts overlap, so their lengths do not add up exactly to the length of the bird.
  const box = new THREE.Box3().setFromObject(object);
  body.scale.setScalar(species.length / (box.max.z - box.min.z));

  let phase = 0;
  return {
    object,
    applyPose,
    update(motion, dt) {
      phase = advanceFlap(phase, motion, dt);
      applyPose(poseBird(phase, motion, pose));
    },
  };
}

function bodyGeometry({ proportions }: BirdSpecies, palette: Palette): THREE.BufferGeometry {
  const { bodyLength, bodyWidth } = proportions;
  // Along the body, then top, bottom and half-width as fractions of the body width.
  const profile = [
    [-0.52, 0.28, -0.2, 0.26],
    [-0.36, 0.4, -0.36, 0.4],
    [-0.16, 0.45, -0.52, 0.48],
    [0.06, 0.43, -0.51, 0.48],
    [0.28, 0.35, -0.37, 0.37],
    [0.5, 0.24, -0.17, 0.23],
    [0.84, 0.105, 0.035, 0.1],
  ] as const;
  const builder = new FacetBuilder();
  const rings = profile.map(([along, top, bottom, half]) =>
    sectionRing(
      {
        top: [top * bodyWidth, along * bodyLength],
        bottom: [bottom * bodyWidth, along * bodyLength],
        halfWidth: half * bodyWidth,
      },
      SEGMENTS,
    ),
  );
  builder.loft(rings, (ring, segment) => {
    const height = facetHeight(segment, SEGMENTS);
    const under = mix(palette.belly, palette.breast, [0.85, 0.7, 0.3, 0, 0, 0][ring]!);
    // Darker over the shoulders, yellower on the rump, with a light scale pattern.
    const scale = (ring + segment) % 2 ? 0.07 : 0;
    const back = ring < 4 ? mantle(palette, [0.06, 0.2, 0.22, 0.05][ring]! + scale) : mix(palette.body, palette.belly, (ring === 4 ? 0.1 : 0.24) + scale);
    return mix(back, under, THREE.MathUtils.smoothstep(-height, -0.3, 0.6));
  });
  return builder.build();
}

/** Shade of the upper back. */
const mantle = ({ body, hood }: Palette, depth: number) => mix(body, hood, depth);

/** Shoulder feathers that hide where the wing enters the body. The origin is the shoulder. */
function scapularGeometry({ proportions }: BirdSpecies, palette: Palette): THREE.BufferGeometry {
  const { bodyWidth, wingChord: chord } = proportions;
  const builder = new FacetBuilder();
  // The front row lies on top of the back row.
  for (const [count, from, length, lift] of [
    [3, -0.02, 0.62, 0],
    [3, -0.24, 0.5, 0.02],
  ] as const) {
    for (let i = 0; i < count; i++) {
      const s = i / (count - 1);
      addFeather(builder, {
        root: [lerp(-0.08, 0.3, s) * bodyWidth, (lerp(0.17, 0.13, s) + lift) * bodyWidth, from * chord],
        angle: lerp(-0.12, 0.1, s),
        length: lerp(length, length * 0.8, s) * chord,
        width: 0.26 * bodyWidth,
        tilt: -0.12,
        droop: 0.2,
        outline: [[0, 0.6], [0.55, 1]],
        top: (_, edge) => mix(mantle(palette, 0.2), palette.coverts, 0.15 + 0.6 * s + 0.1 * edge),
      });
    }
  }
  return builder.build();
}

/** Tucked legs: bright thighs beside the vent and closed feet under the tail. */
function legsGeometry({ proportions }: BirdSpecies, palette: Palette): THREE.BufferGeometry {
  const { bodyLength, bodyWidth, legLength } = proportions;
  const builder = new FacetBuilder();
  for (const side of [1, -1]) {
    const start = 0.08 * bodyLength;
    const x = side * 0.25 * bodyWidth;
    const y = -0.33 * bodyWidth;
    const ring = (segments: number) => ([along, radius, rise]: readonly [number, number, number]) => {
      const center = y + rise * bodyWidth;
      const z = start + along * legLength;
      const r = radius * bodyWidth;
      return sectionRing({ top: [center + r, z], bottom: [center - r, z], halfWidth: r }, segments, x);
    };
    builder.loft(
      ([[0, 0.08, 0.06], [0.55, 0.17, 0], [1.3, 0.06, 0.07]] as const).map(ring(6)),
      () => palette.thighs,
    );
    builder.loft(
      ([[1.1, 0.045, 0.03], [1.5, 0.06, 0.04], [1.95, 0.015, 0.1]] as const).map(ring(4)),
      () => palette.feet,
    );
  }
  return builder.build();
}

function headGeometry({ proportions }: BirdSpecies, palette: Palette): THREE.BufferGeometry {
  const size = proportions.headSize;
  const builder = new FacetBuilder();
  const section = (top: [number, number], bottom: [number, number], halfWidth: number): Section => ({
    top: [top[0] * size, top[1] * size],
    bottom: [bottom[0] * size, bottom[1] * size],
    halfWidth: halfWidth * size,
  });

  // Front to back. The hood ends on a slanted ring: far back on the crown, close behind the bill on the throat.
  const rings = [
    section([0.27, -1.13], [-0.2, -1.07], 0.22),
    section([0.44, -1.02], [-0.36, -0.98], 0.38),
    section([0.55, -0.76], [-0.45, -0.84], 0.48),
    section([0.57, -0.44], [-0.47, -0.66], 0.51),
    section([0.54, -0.06], [-0.48, -0.5], 0.5),
    section([0.53, 0.03], [-0.5, -0.42], 0.51),
    section([0.47, 0.32], [-0.6, 0.12], 0.53),
    section([0.3, 0.62], [-0.3, 0.45], 0.3),
  ].map((ring) => sectionRing(ring, SEGMENTS));
  // Ragged edge, like feather tips lying over the green.
  for (const edge of [4, 5]) {
    rings[edge] = rings[edge]!.map(([x, y, z], i) => [x, y, z + (i % 2 ? 0.055 : -0.055) * size]);
  }
  const { hood, body, breast } = palette;
  const crown = mix(hood, new THREE.Color(0x4a4a63), 0.28);
  const fringe = mix(hood, body, 0.3);
  builder.loft(rings, (ring, segment) => {
    const height = facetHeight(segment, SEGMENTS);
    if (ring < 4) return height > 0.6 ? crown : hood;
    if (ring === 4) return fringe;
    return mix(body, mix(palette.belly, breast, 0.85), THREE.MathUtils.smoothstep(-height, -0.3, 0.6));
  });

  addBill(builder, proportions, palette);
  for (const side of [1, -1]) addEye(builder, side, size, palette);
  return builder.build();
}

/** Strongly hooked upper bill over a short lower one. Units are bill sizes from the forehead. */
function addBill(builder: FacetBuilder, { headSize, billSize }: BirdSpecies['proportions'], palette: Palette): void {
  const at = (y: number, z: number): [number, number] => [-0.02 * headSize + y * billSize, -1.02 * headSize + z * billSize];
  const ring = (top: [number, number], bottom: [number, number], halfWidth: number) =>
    sectionRing({ top: at(...top), bottom: at(...bottom), halfWidth: halfWidth * billSize }, 6);
  const { bill, eyeRing } = palette;
  const shine = mix(bill, eyeRing, 0.07);
  const cere = mix(bill, eyeRing, 0.24);
  // From the tip back to the forehead.
  builder.loft(
    [
      ring([-0.92, -0.82], [-0.94, -0.78], 0.02),
      ring([-0.36, -1.08], [-0.6, -0.68], 0.2),
      ring([0.16, -0.94], [-0.42, -0.5], 0.36),
      ring([0.5, -0.52], [-0.38, -0.26], 0.46),
      ring([0.65, -0.2], [-0.36, -0.08], 0.49),
      ring([0.68, 0.1], [-0.34, 0.1], 0.47),
    ],
    (part, segment) => {
      if (segment > 2) return bill;
      return part >= 3 ? cere : shine;
    },
  );
  builder.loft(
    [ring([-0.42, -0.58], [-0.62, -0.52], 0.2), ring([-0.3, -0.36], [-0.78, -0.24], 0.35), ring([-0.2, 0.1], [-0.76, 0.15], 0.38)],
    () => bill,
  );
}

function addEye(builder: FacetBuilder, side: number, size: number, palette: Palette): void {
  const center = new THREE.Vector3(side * 0.475, 0.13, -0.78).multiplyScalar(size);
  const outward = new THREE.Vector3(side, 0.12, -0.24).normalize();
  const right = new THREE.Vector3(0, 1, 0).cross(outward).normalize();
  const up = outward.clone().cross(right);
  const at = (x: number, y: number, lift: number): Point =>
    center
      .clone()
      .addScaledVector(right, x * size)
      .addScaledVector(up, y * size)
      .addScaledVector(outward, lift * size)
      .toArray();
  const corners = 8;
  const rim = (corner: number, radius: number, lift: number) => {
    const angle = ((corner + 0.5) / corners) * Math.PI * 2;
    return at(Math.cos(angle) * radius, Math.sin(angle) * radius, lift);
  };
  for (let i = 0; i < corners; i++) {
    builder.quad(rim(i, 0.2, -0.03), rim(i + 1, 0.2, -0.03), rim(i + 1, 0.14, 0.05), rim(i, 0.14, 0.05), palette.eyeRing);
    builder.triangle(rim(i, 0.14, 0.05), rim(i + 1, 0.14, 0.05), at(0, 0, 0.09), palette.eye);
  }
  // Glint, up and towards the bill.
  const x = side * 0.045;
  builder.quad(at(x - 0.028, 0.02, 0.1), at(x + 0.028, 0.02, 0.1), at(x + 0.028, 0.076, 0.09), at(x - 0.028, 0.076, 0.09), palette.eyeRing);
}

/** Long graduated tail: the middle feathers are the longest and lie on top. */
function tailGeometry({ proportions }: BirdSpecies, palette: Palette): THREE.BufferGeometry {
  const { tailLength, tailWidth } = proportions;
  const { tail, tailTip, tailUnder } = palette;
  const builder = new FacetBuilder();
  const pairs = 4;
  for (let i = -pairs; i <= pairs; i++) {
    const rank = Math.abs(i);
    const side = Math.sign(i);
    addFeather(builder, {
      root: [i * 0.045 * tailWidth, -rank * 0.02 * tailWidth, 0],
      angle: i * 0.034,
      length: tailLength * (1 - 0.135 * rank),
      width: tailWidth * (rank ? 0.32 : 0.36),
      tilt: -0.16 * side,
      droop: 0.03,
      outline: [[0, 0.75], [0.45, 1], [0.8, 0.72]],
      top: (along, edge) => {
        const blue = THREE.MathUtils.smoothstep(along, 0.4, 0.95);
        return mix(tail, tailTip, Math.min(1, blue + (edge === side ? 0.22 : 0)));
      },
      bottom: (along) => mix(tailUnder, tailTip, along * 0.25),
    });
  }
  return builder.build();
}

/** Aerofoil section at a distance along the wing, ordered for `loft` along +X. */
function wingSection(x: number, front: number, width: number, thickness: number): Point[] {
  return [
    [x, 0.6 * thickness, front + 0.22 * width],
    [x, 0.45 * thickness, front + 0.65 * width],
    [x, 0, front + width],
    [x, -0.35 * thickness, front + 0.6 * width],
    [x, -0.4 * thickness, front + 0.15 * width],
    [x, 0, front],
  ];
}

/** Arm with green coverts over blue-black secondaries. */
function innerWingGeometry({ proportions }: BirdSpecies, palette: Palette): THREE.BufferGeometry {
  const { innerWing, wingChord: chord } = proportions;
  const { coverts, body, belly, flightFeathers, underwing } = palette;
  const builder = new FacetBuilder();
  const lining = mix(belly, coverts, 0.4);
  builder.loft(
    [
      wingSection(-0.06 * innerWing, -0.16 * chord, 0.5 * chord, 0.2 * chord),
      wingSection(0.5 * innerWing, -0.36 * chord, 0.6 * chord, 0.15 * chord),
      wingSection(1.03 * innerWing, -0.4 * chord, 0.52 * chord, 0.11 * chord),
    ],
    (part, segment) => {
      if (segment >= 2 && segment < 5) return lining;
      return part === 0 ? mix(mantle(palette, 0.1), coverts, 0.4) : mix(coverts, belly, segment === 5 ? 0.15 : 0);
    },
  );
  const light = mix(flightFeathers, palette.tailTip, 0.22);
  const dark = mix(flightFeathers, underwing, 0.45);
  const secondaries = 6;
  for (let i = 0; i < secondaries; i++) {
    const s = i / (secondaries - 1);
    addFeather(builder, {
      root: [lerp(0.08, 0.98, s) * innerWing, -0.004 * chord * i, 0.02 * chord],
      angle: lerp(-0.06, 0.12, s),
      length: lerp(0.56, 0.66, s) * chord,
      width: (innerWing / secondaries) * 1.5,
      tilt: 0.07,
      outline: [[0, 0.8], [0.72, 1]],
      top: (_, edge) => (edge > 0 ? light : dark),
      bottom: () => underwing,
    });
  }
  // Two scalloped rows of coverts.
  for (const [count, from, length, height, color] of [
    [6, 0.02, 0.36, 0.05, mix(coverts, body, 0.7)],
    [4, -0.12, 0.3, 0.085, mix(coverts, belly, 0.25)],
  ] as const) {
    for (let i = 0; i < count; i++) {
      const s = i / (count - 1);
      addFeather(builder, {
        root: [lerp(0.1, 0.96, s) * innerWing, height * chord, from * chord],
        angle: lerp(-0.04, 0.1, s),
        length: length * chord,
        width: (innerWing / count) * 1.35,
        tilt: 0.05,
        droop: 0.12,
        outline: [[0, 0.9], [0.65, 1]],
        top: () => mix(mantle(palette, 0.1), color, Math.min(1, 0.3 + s * 1.4)),
      });
    }
  }
  return builder.build();
}

/** Hand with fanned primaries whose tips stand apart. The origin is the wrist. */
function outerWingGeometry({ proportions }: BirdSpecies, palette: Palette): THREE.BufferGeometry {
  const { outerWing, wingChord: chord } = proportions;
  const { coverts, belly, flightFeathers, underwing, tailTip } = palette;
  const builder = new FacetBuilder();
  const front = -0.24 * chord;
  const lining = mix(belly, coverts, 0.4);
  builder.loft(
    [
      wingSection(-0.07 * outerWing, front, 0.5 * chord, 0.1 * chord),
      wingSection(0.2 * outerWing, front - 0.01 * chord, 0.42 * chord, 0.08 * chord),
      wingSection(0.46 * outerWing, front + 0.05 * chord, 0.2 * chord, 0.05 * chord),
    ],
    (part, segment) => {
      if (segment >= 2 && segment < 5) return lining;
      return part === 0 ? coverts : mix(coverts, flightFeathers, 0.3);
    },
  );
  const light = mix(flightFeathers, tailTip, 0.22);
  const dark = mix(flightFeathers, underwing, 0.45);
  const primaries = 9;
  for (let i = 0; i < primaries; i++) {
    const s = i / (primaries - 1);
    const reach = Math.sin((Math.PI / 2) * Math.min(1, 1.35 * s));
    addFeather(builder, {
      root: [lerp(0.02, 0.4, s) * outerWing, -0.006 * chord * (i + 4), lerp(0.16, -0.12, s) * chord],
      angle: lerp(0.12, 1.24, s ** 0.85),
      length: lerp(0.62 * chord, 0.65 * outerWing, reach),
      width: lerp(0.26, 0.2, s) * chord,
      tilt: 0.08,
      droop: 0.04,
      top: (along, edge) => (edge > 0 ? mix(light, dark, along * 0.6) : dark),
      bottom: () => underwing,
    });
  }
  const greaterCoverts = 4;
  for (let i = 0; i < greaterCoverts; i++) {
    const s = i / (greaterCoverts - 1);
    addFeather(builder, {
      root: [lerp(0.02, 0.36, s) * outerWing, 0.045 * chord, lerp(-0.02, -0.12, s) * chord],
      angle: lerp(0.1, 1.05, s),
      length: lerp(0.34, 0.42, s) * chord,
      width: 0.23 * chord,
      tilt: 0.05,
      droop: 0.12,
      outline: [[0, 0.9], [0.65, 1]],
      top: () => mix(coverts, flightFeathers, 0.1 + 0.45 * s),
    });
  }
  return builder.build();
}
