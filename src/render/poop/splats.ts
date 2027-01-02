import * as THREE from 'three';
import { MAX_SPLATS, SPLAT_LIFETIME } from '../../sim/poop';
import type { Splat } from '../../sim/street-life';
import { layOnSurface } from './surface';

export interface Splats {
  readonly object: THREE.Object3D;
  update(splats: readonly Splat[]): void;
}

const WHITE = 0xfffaec;
const RIM = 0xe6e2cd;
const OLIVE = 0x77743f;

/** Length of the lobes in metres, starting towards +Z, where the longest drip is. */
const LOBES = [0.52, 0.3, 0.37, 0.27, 0.39, 0.29, 0.34];
/** Half the width of their round ends, and the distance of the notches between them. */
const LOBE_END = 0.085;
const NOTCH = 0.22;
/** Distance, angle and size of the drops around it. */
const SPECKS = [
  [0.47, 0.9, 0.05],
  [0.44, 2.9, 0.04],
  [0.5, 4.3, 0.055],
  [0.43, 5.5, 0.035],
] as const;
/** From the middle to the furthest speck. */
const EXTENT = 0.56;
/** It reaches at most this far on a small face, as a share of its smaller side, to stay on a bench unless it lands at the edge. */
const SHARE_OF_ROOM = 0.42;
/** Above the surface in metres. The offset in the material does the rest in the distance. */
const LIFT = 0.012;
const SPREAD_TIME = 0.12;
const DRYING_TIME = 4;

/** Full size soon after the landing, with a little overshoot, until it dries up at the end. */
export function splatSize(age: number): number {
  const spread = Math.min(1, age / SPREAD_TIME);
  const overshoot = 0.35 * Math.sin(spread * Math.PI);
  return (0.3 + 0.7 * spread + overshoot) * THREE.MathUtils.clamp((SPLAT_LIFETIME - age) / DRYING_TIME, 0, 1);
}

/** Scale of a whole splat on a face with this much room. No two neighbours are alike. */
export const splatScale = (id: number, room: number): number =>
  Math.min(0.85 + 0.3 * ((id * 0.618) % 1), (room * SHARE_OF_ROOM) / EXTENT);

/** Lies on y = 0. */
function createSplatGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const at = (radius: number, angle: number, height: number, x = 0, z = 0) =>
    [x + Math.sin(angle) * radius, height, z + Math.cos(angle) * radius] as const;
  const triangle = (a: readonly number[], b: readonly number[], c: readonly number[], color: THREE.Color) => {
    positions.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) colors.push(color.r, color.g, color.b);
  };
  const white = new THREE.Color(WHITE);
  const rim = new THREE.Color(RIM);
  const olive = new THREE.Color(OLIVE);

  const step = (2 * Math.PI) / LOBES.length;
  const hub = (i: number) => at(0.17, (i - 0.5) * step, 0.02);
  const notch = (i: number) => at(NOTCH, (i - 0.5) * step, 0);
  LOBES.forEach((length, i) => {
    const end = LOBE_END / length;
    const [left, right] = [at(length, i * step - end, 0), at(length, i * step + end, 0)];
    triangle([0, 0.03, 0], hub(i), hub(i + 1), white);
    triangle(hub(i), notch(i), left, rim);
    triangle(hub(i), left, right, rim);
    triangle(hub(i), right, hub(i + 1), white);
    triangle(hub(i + 1), right, notch(i + 1), rim);
  });
  /** Flat, from as few triangles as possible: there can be many splats. */
  const disc = (radius: number, corners: number, height: number, x: number, z: number, color: THREE.Color) => {
    const corner = (i: number) => at(radius, (i / corners) * 2 * Math.PI, height, x, z);
    for (let i = 1; i < corners - 1; i++) triangle(corner(0), corner(i), corner(i + 1), color);
  };
  // The dark middle, a little aside.
  disc(0.09, 7, 0.036, 0.02, 0.01, olive);
  for (const [distance, angle, size] of SPECKS) {
    const [x, , z] = at(distance, angle, 0);
    disc(size * 1.1, 4, 0.006, x, z, white);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** Marks on streets, roofs and walls, in one draw call. */
export function createSplats(): Splats {
  const material = new THREE.MeshLambertMaterial({
    vertexColors: true,
    // Over all layers of the ground.
    polygonOffset: true,
    polygonOffsetFactor: -6,
    polygonOffsetUnits: -30,
  });
  const object = new THREE.InstancedMesh(createSplatGeometry(), material, MAX_SPLATS);
  object.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  object.frustumCulled = false;
  object.receiveShadow = true;
  object.renderOrder = 6;

  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  return {
    object,
    update(splats) {
      object.count = Math.min(splats.length, MAX_SPLATS);
      for (let i = 0; i < object.count; i++) {
        const splat = splats[i]!;
        const size = splatSize(splat.age) * splatScale(splat.id, splat.room);
        position.set(splat.x + splat.nx * LIFT, splat.y + splat.ny * LIFT, splat.z + splat.nz * LIFT);
        layOnSurface(splat, splat.id * 2.4, turn);
        object.setMatrixAt(i, matrix.compose(position, turn, scale.setScalar(Math.max(size, 0.001))));
      }
      object.instanceMatrix.needsUpdate = object.count > 0;
    },
  };
}
