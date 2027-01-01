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

  const outline = LOBES.flatMap((length, i) => {
    const angle = (i / LOBES.length) * 2 * Math.PI;
    const end = LOBE_END / length;
    return [
      [angle - end, length],
      [angle + end, length],
      [angle + Math.PI / LOBES.length, NOTCH],
    ] as const;
  });
  outline.forEach(([from, radius], i) => {
    const [angle, next] = outline[(i + 1) % outline.length]!;
    const to = i + 1 < outline.length ? angle : angle + 2 * Math.PI;
    const [a, b] = [at(0.17, from, 0.02), at(0.17, to, 0.02)];
    triangle([0, 0.03, 0], a, b, white);
    triangle(a, at(radius, from, 0), at(next, to, 0), rim);
    triangle(a, at(next, to, 0), b, i % 2 ? white : rim);
  });
  // The dark middle, a little aside.
  for (let i = 0; i < 7; i++) {
    const edge = (turn: number) => at(0.085, (turn / 7) * 2 * Math.PI, 0.034, 0.02, 0.01);
    triangle([0.02, 0.038, 0.01], edge(i), edge(i + 1), olive);
  }
  for (const [distance, angle, size] of SPECKS) {
    const [x, , z] = at(distance, angle, 0);
    for (let i = 0; i < 5; i++) {
      triangle([x, 0.012, z], at(size, (i / 5) * 2 * Math.PI, 0, x, z), at(size, ((i + 1) / 5) * 2 * Math.PI, 0, x, z), white);
    }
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
        const size = splatSize(splat.age) * (0.85 + 0.3 * ((splat.id * 0.618) % 1));
        position.set(splat.x + splat.nx * LIFT, splat.y + splat.ny * LIFT, splat.z + splat.nz * LIFT);
        layOnSurface(splat, splat.id * 2.4, turn);
        object.setMatrixAt(i, matrix.compose(position, turn, scale.setScalar(Math.max(size, 0.001))));
      }
      object.instanceMatrix.needsUpdate = object.count > 0;
    },
  };
}
