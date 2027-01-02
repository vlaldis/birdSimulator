import * as THREE from 'three';
import { STRIDE_LENGTH } from '../../sim/people';
import type { Person } from '../../sim/street-life';
import { createFarPerson, createNearPerson } from './geometry';
import { solidityOf } from './in-the-way';
import { lookOf, without, type Look } from './looks';
import { createPersonMaterials, type PersonMaterials } from './material';
import { drawnHeadHeight, SEAT_BEHIND, seatedShare, sincePeck } from './seated';

export interface PeopleView {
  readonly object: THREE.Object3D;
  /**
   * Prepares the people for this camera; `alpha` is the share of a step since the last one. Call it before every
   * render, also before a second one in the same frame. People who hide the `bird` from this camera dissolve; without
   * it everybody is solid. `seconds` is the clock by which people on the benches move.
   */
  update(people: readonly Person[], camera: THREE.Camera, alpha: number, bird?: Readonly<THREE.Vector3>, seconds?: number): void;
}

/** People closer than this are drawn in full detail. */
export const NEAR_DISTANCE = 25;
/** Between these distances people shrink to nothing; they are only a few pixels tall there. */
export const FADE_START = 125;
export const FADE_END = 140;

/** Near people beyond this limit are drawn in the simple version. */
const MAX_NEAR = 160;
const MAX_FAR = 2000;
/** A sphere of this radius at this height holds a person and the shadow. */
const MIDDLE = 0.9;
const RADIUS = 2.5;
/** People this close are always drawn: their shadows have to be there for the splat cam, which looks elsewhere. */
const SHADOW_DISTANCE = 60;
/** A splat shrinks away at the end, in seconds. */
const CLEANING_TIME = 2;

/** What the shader gets for each person, with the number of values. */
const ATTRIBUTES = [
  ['placement', 4],
  ['motion', 4],
  ['paintsA', 3],
  ['paintsB', 3],
  ['form', 4],
  ['moment', 2],
] as const;
const VALUES = 20;

/** Share of the full size at a distance from the camera. */
export const sizeAt = (distance: number) => 1 - THREE.MathUtils.clamp((distance - FADE_START) / (FADE_END - FADE_START), 0, 1);

/** The phase of the walk at the moment that is drawn, `alpha` of a step after the previous one. */
export function strideAt({ x, z, previousX, previousZ, stride, height }: Person, alpha: number): number {
  const pending = (1 - alpha) * Math.sqrt((x - previousX) ** 2 + (z - previousZ) ** 2);
  return stride - (2 * Math.PI * pending) / (STRIDE_LENGTH * height);
}

/** People drawn with one geometry. */
class Crowd {
  readonly mesh: THREE.Mesh;
  count = 0;
  /** Those after the first `inPicture` are only drawn for their shadows. */
  inPicture = 0;
  private readonly data: Float32Array;
  private readonly buffer: THREE.InstancedInterleavedBuffer;

  constructor(
    private readonly geometry: THREE.InstancedBufferGeometry,
    readonly limit: number,
    { material, depthMaterial }: PersonMaterials,
  ) {
    this.data = new Float32Array(limit * VALUES);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, VALUES);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    let offset = 0;
    for (const [name, size] of ATTRIBUTES) {
      geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, size, offset));
      offset += size;
    }
    geometry.instanceCount = 0;
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.customDepthMaterial = depthMaterial;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    // Chosen person by person instead.
    this.mesh.frustumCulled = false;
    this.mesh.onBeforeShadow = () => {
      geometry.instanceCount = this.count;
    };
    this.mesh.onAfterShadow = () => {
      geometry.instanceCount = this.inPicture;
    };
  }

  add(person: Person, look: Look, alpha: number, size: number, camera: THREE.Vector3, bird?: Readonly<THREE.Vector3>): void {
    const { data } = this;
    let i = this.count++ * VALUES;
    const seated = seatedShare(person);
    const x = person.previousX + (person.x - person.previousX) * alpha;
    const z = person.previousZ + (person.z - person.previousZ) * alpha;
    const yaw = person.previousYaw + (person.yaw - person.previousYaw) * alpha;
    data[i++] = x;
    data[i++] = z;
    data[i++] = yaw;
    data[i++] = person.height * size;
    data[i++] = strideAt(person, alpha);
    data[i++] = person.speed;
    data[i++] = person.reaction === 'outraged' ? person.reactionAge : -1;
    data[i++] = Math.min(1, person.dirtyFor / CLEANING_TIME);
    data[i++] = look.skin;
    data[i++] = look.hair;
    data[i++] = look.top;
    data[i++] = look.bottom;
    data[i++] = look.shoes;
    data[i++] = look.accent;
    data[i++] = look.build;
    data[i++] = look.shape;
    data[i++] = look.options;
    const behind = seated * SEAT_BEHIND;
    data[i++] = bird ? solidityOf(x - Math.sin(yaw) * behind, z + Math.cos(yaw) * behind, drawnHeadHeight(person, seated), camera, bird) : 1;
    data[i++] = sincePeck(person);
    data[i] = seated;
  }

  upload(): void {
    this.geometry.instanceCount = this.inPicture;
    if (this.count === 0) return;
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0, this.count * VALUES);
    this.buffer.needsUpdate = true;
  }
}

/** Everyone in the streets, in two draw calls and two more for their shadows. */
export function createPeopleView(): PeopleView {
  const cleared = new THREE.Vector3();
  const clock = { value: 0 };
  const materials = createPersonMaterials(cleared, clock);
  const near = new Crowd(createNearPerson(), MAX_NEAR, materials);
  const far = new Crowd(createFarPerson(), MAX_FAR, materials);
  const object = new THREE.Group();
  object.add(near.mesh, far.mesh);

  /** By position in the list, with the number that each was made from. */
  const looks: { from: number; look: Look }[] = [];
  const frustum = new THREE.Frustum();
  const view = new THREE.Matrix4();
  const sphere = new THREE.Sphere(new THREE.Vector3(), RADIUS);
  const eye = new THREE.Vector3();

  return {
    object,
    update(people, camera, alpha, bird, seconds = performance.now() / 1000) {
      clock.value = seconds;
      camera.updateMatrixWorld();
      eye.setFromMatrixPosition(camera.matrixWorld);
      cleared.copy(bird ?? eye);
      frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      near.count = far.count = 0;
      // First those in the picture, then the close ones outside it.
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < people.length; i++) {
          const person = people[i]!;
          sphere.center.set(person.x, MIDDLE, person.z);
          const distance = sphere.center.distanceTo(eye);
          if (distance >= (pass === 0 ? FADE_END : SHADOW_DISTANCE) || frustum.intersectsSphere(sphere) !== (pass === 0)) continue;
          let known = looks[i];
          if (known?.from !== person.look) known = looks[i] = { from: person.look, look: person.seat < 0 ? lookOf(person.look) : without(lookOf(person.look), 'backpack') };
          const crowd = distance < NEAR_DISTANCE && near.count < near.limit ? near : far;
          if (crowd.count < crowd.limit) crowd.add(person, known.look, alpha, sizeAt(distance), eye, bird);
        }
        if (pass > 0) continue;
        near.inPicture = near.count;
        far.inPicture = far.count;
      }
      near.upload();
      far.upload();
    },
  };
}
