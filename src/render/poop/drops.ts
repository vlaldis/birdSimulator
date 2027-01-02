import * as THREE from 'three';
import { SEAT_BEHIND } from '../../sim/people';
import { DIRTY_TIME, MAX_DROPS } from '../../sim/poop';
import type { Drop, StreetLife } from '../../sim/street-life';
import { drawnHeadHeight, sincePeck } from '../people/seated';

export interface Drops {
  readonly object: THREE.Object3D;
  /**
   * `pending` is the time in seconds from the drawn moment to the state. `tailHeight` is how far the drawn tail is above
   * the place where a drop leaves the bird, in metres.
   */
  update(life: StreetLife, pending: number, tailHeight?: number): void;
}

const WHITE = 0xfffbee;
const OLIVE = 0x7d7a45;
/** Replaces both colours of a drop where water splashes. */
const WATER = new THREE.Color(0xa6e0ee);
/** Leaves a drop its colours. */
const PLAIN = new THREE.Color(0xffffff);

/** Larger than life, to be seen from a flying bird. In metres. */
const DROP_RADIUS = 0.1;
/** A drop leaves the bird small and reaches its full size after this fall, in metres. */
const GROWING_FALL = 3;
const SMALLEST = 0.25;
/** A drop starts at the drawn tail and is on its real path after this fall, in metres. */
const JOINING_FALL = 1;

/** Blobs that fly apart where a drop lands. */
const BLOBS = 11;
export const BURST_TIME = 0.55;
const BLOB_RADIUS = 0.055;
const GRAVITY = 9.8;
/** Of a blob on the ground, above it in metres. */
const REST_HEIGHT = 0.02;
const MAX_BURSTS = 16;
/** A bird makes several bursts at once, each higher than the one before. */
const BIRD_BURSTS = 3;
const GOLDEN_ANGLE = 2.4;
/** Where on a person a drop bursts, as a share of the height. */
const HEAD = 0.97;

const UP = new THREE.Vector3(0, 1, 0);

/** A drop of radius 1 with its tail at +Y. */
function createDropGeometry(): THREE.BufferGeometry {
  const profile = [
    [0, -1],
    [0.72, -0.7],
    [1, 0],
    [0.6, 0.95],
    [0, 2.6],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const lathe = new THREE.LatheGeometry(profile, 7).toNonIndexed().getAttribute('position');
  const corners: number[] = [];
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < lathe.count; i += 3) {
    [a, b, c].forEach((corner, j) => corner.fromBufferAttribute(lathe, i + j));
    // At both ends of the drop every second triangle has no area.
    if (new THREE.Triangle(a, b, c).getArea() > 1e-6) corners.push(...a, ...b, ...c);
  }
  const positions = new THREE.Float32BufferAttribute(corners, 3);
  const geometry = new THREE.BufferGeometry().setAttribute('position', positions);
  geometry.computeVertexNormals();
  const colors = new Float32Array(positions.count * 3);
  const white = new THREE.Color(WHITE);
  const olive = new THREE.Color(OLIVE);
  for (let i = 0; i < positions.count; i++) {
    const facet = Math.floor(i / 3) * 3;
    const middle = (positions.getY(facet) + positions.getY(facet + 1) + positions.getY(facet + 2)) / 3;
    (middle > 1.1 ? olive : white).toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

/** Falling drops, the blobs of bursts and the splashes of the newest ripples, in one draw call. */
export function createDrops(): Drops {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: WHITE, emissiveIntensity: 0.25 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <color_vertex>',
      '#include <color_vertex>\nif (instanceColor.r < 0.99) vColor.rgb = instanceColor;',
    );
  };
  const object = new THREE.InstancedMesh(createDropGeometry(), material, MAX_DROPS + MAX_BURSTS * BLOBS);
  object.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  object.frustumCulled = false;
  // There from the start, so that the shader is compiled only once.
  object.setColorAt(0, PLAIN);
  object.instanceColor!.setUsage(THREE.DynamicDrawUsage);

  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const velocity = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const side = new THREE.Vector3();
  const across = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  /** How far above its real path each drop was first drawn. */
  const offsets = new WeakMap<Drop, number>();

  let color = PLAIN;
  const add = (radius: number, stretch: number) => {
    if (object.count >= object.instanceMatrix.count) return;
    turn.setFromUnitVectors(UP, velocity.normalize().negate());
    object.setColorAt(object.count, color);
    object.setMatrixAt(object.count++, matrix.compose(position, turn, scale.set(radius, radius * stretch, radius)));
  };

  /** Blobs come to rest at the height `floor`. `strength` is that of their start, and `size` theirs. */
  const addBurst = (x: number, y: number, z: number, age: number, id: number, floor: number, strength = 1, size = 1) => {
    side.set(normal.y, normal.z, normal.x).cross(normal).normalize();
    across.crossVectors(normal, side);
    for (let i = 0; i < BLOBS; i++) {
      const angle = i * GOLDEN_ANGLE + id;
      const out = 1.3 + 1.1 * ((i * 0.37) % 1);
      const rise = 1.7 + 1.9 * ((i * 0.61) % 1);
      velocity
        .copy(normal)
        .multiplyScalar(rise)
        .addScaledVector(side, Math.cos(angle) * out)
        .addScaledVector(across, Math.sin(angle) * out)
        .multiplyScalar(strength);
      position.set(x, y, z).addScaledVector(velocity, age);
      position.y = Math.max(floor, position.y - (GRAVITY / 2) * age * age);
      velocity.y -= GRAVITY * age;
      add(size * BLOB_RADIUS * (0.6 + 0.7 * ((i * 0.53) % 1)) * Math.sqrt(1 - age / BURST_TIME), 0.8);
    }
  };

  return {
    object,
    update({ drops, splats, people, ripples }, pending, tailHeight = 0) {
      object.count = 0;
      color = PLAIN;
      for (let i = 0; i < drops.length; i++) {
        const drop = drops[i]!;
        velocity.set(drop.vx, drop.vy, drop.vz);
        position.set(drop.x, drop.y, drop.z).addScaledVector(velocity, -pending);
        if (!offsets.has(drop)) offsets.set(drop, tailHeight);
        position.y += offsets.get(drop)! * (1 - THREE.MathUtils.smoothstep(drop.fallen, 0, JOINING_FALL));
        const grown = THREE.MathUtils.clamp(drop.fallen / GROWING_FALL, SMALLEST, 1);
        add(DROP_RADIUS * grown, 1);
      }
      // A street gets a splat where the drop lands. On a person only the fresh dirt tells.
      for (let i = splats.length - 1; i >= 0 && splats[i]!.age < BURST_TIME; i--) {
        const splat = splats[i]!;
        normal.set(splat.nx, splat.ny, splat.nz);
        // From a wall or a ceiling they fall on, until something else hides them.
        addBurst(splat.x, splat.y, splat.z, splat.age, splat.id, splat.ny > 0.5 ? splat.y + REST_HEIGHT : -Infinity);
      }
      for (let i = 0; i < people.length; i++) {
        const person = people[i]!;
        const { dirtyFor, x, z, yaw, seat, reactionAge, id } = person;
        const age = DIRTY_TIME - dirtyFor;
        if (age >= BURST_TIME) continue;
        normal.copy(UP);
        // Where the head was at the hit: somebody startled or hit before had already jumped up from the bench.
        const wasSeated = seat >= 0 && sincePeck(person) <= reactionAge && reactionAge - age < BURST_TIME / 4 ? 1 : 0;
        const behind = wasSeated * SEAT_BEHIND;
        const y = drawnHeadHeight(person, wasSeated) * HEAD;
        addBurst(x - Math.sin(yaw) * behind, y, z + Math.cos(yaw) * behind, Math.max(age, 0), id, REST_HEIGHT);
      }
      color = WATER;
      normal.copy(UP);
      for (let i = ripples.length - 1; i >= 0 && ripples[i]!.age < BURST_TIME; i--) {
        const { x, y, z, age, id, size } = ripples[i]!;
        const since = Math.max(age - pending, 0);
        if (size < 1) addBurst(x, y, z, since, id, -Infinity, 0.9, 0.7);
        else for (let burst = 0; burst < BIRD_BURSTS; burst++) addBurst(x, y, z, since, id + burst, -Infinity, 0.45 + 0.3 * burst, 0.5 + 0.12 * burst);
      }
      object.instanceMatrix.needsUpdate = object.count > 0;
      object.instanceColor!.needsUpdate = object.count > 0;
    },
  };
}
