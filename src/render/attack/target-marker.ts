import * as THREE from 'three';
import type { BirdState } from '../../sim/flight';
import { SEAT_BEHIND } from '../../sim/people';
import type { Attack, Person } from '../../sim/street-life';
import { drawnHeadHeight, seatedShare } from '../people/seated';

export interface TargetMarker {
  readonly object: THREE.Object3D;
  /** `alpha` is the share of a step since the last one. Call it when the camera is in its place. */
  update(attack: Readonly<Attack>, bird: Readonly<BirdState>, people: readonly Person[], camera: THREE.Camera, alpha: number, dt: number): void;
}

/** Above the head, where a flying bird looks. In metres. */
const ABOVE_HEAD = 0.12;
/** A walking bird sees only legs, so there the marker floats this high and this far from the person, on the bird's side. */
const LOW_HEIGHT = 0.42;
const LOW_ASIDE = 0.22;
/** Height of the marker: this share of its distance, so that it is equally large on the screen, but at least so many metres. */
const SIZE = { perDistance: 0.055, min: 0.11 };
/** It nods towards the person by this share of its height. */
const NOD = 0.16;
const NODS_PER_SECOND = 1.6;
/** How quickly it slides to another person, grows and shrinks, and changes its height, per second. */
const SLIDE_RESPONSE = 14;
const SIZE_RESPONSE = 22;
const LOW_RESPONSE = 6;
const HIDDEN_SIZE = 0.02;

const NAVY = 0x18263a;
const WHITE = 0xffffff;
const CORAL = 0xff4f5e;

/** Half of the outline from the tip, which is at the origin, to the top. The marker is 1 high. */
const OUTLINE = [[0, 0], [0.2, 0.2], [0.4, 0.5], [0.44, 0.72], [0.33, 0.91], [0.15, 1], [0, 1]] as const;
const CENTRE = 0.62;

/** A round-headed beak that points down, with two eyes. Later triangles are drawn over earlier ones. */
function createGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const add = (corners: readonly (readonly [number, number])[], centre: readonly [number, number], hex: number) => {
    const color = new THREE.Color(hex);
    corners.forEach((corner, i) => {
      for (const [x, y] of [centre, corner, corners[(i + 1) % corners.length]!]) {
        positions.push(x, y, 0);
        colors.push(color.r, color.g, color.b);
      }
    });
  };
  const whole = [...OUTLINE, ...OUTLINE.slice(1, -1).reverse().map(([x, y]) => [-x, y] as const)];
  for (const [size, color] of [[1, NAVY], [0.86, WHITE], [0.68, CORAL]] as const) {
    add(whole.map(([x, y]) => [x * size, CENTRE + (y - CENTRE) * size] as const), [0, CENTRE], color);
  }
  for (const side of [-1, 1]) {
    for (const [radius, color] of [[0.115, WHITE], [0.06, NAVY]] as const) {
      const middle = [side * 0.135, 0.7] as const;
      const eye = Array.from({ length: 8 }, (_, i) => {
        const angle = (i / 8) * 2 * Math.PI;
        return [middle[0] + Math.cos(angle) * radius, middle[1] + Math.sin(angle) * radius] as const;
      });
      add(eye, middle, color);
    }
  }
  return new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    .setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
}

const catchUp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/** Floats over the person whom an attack would reach now, and slides over when that is somebody else. */
export function createTargetMarker(): TargetMarker {
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    // Not see-through, but this way the layers in one plane cover each other in order.
    transparent: true,
    depthWrite: false,
    forceSinglePass: true,
    fog: false,
  });
  const object = new THREE.Mesh(createGeometry(), material);
  object.renderOrder = 21;
  object.visible = false;

  const place = new THREE.Vector3();
  /** From the person to where the marker is drawn, while it slides over. */
  const offset = new THREE.Vector3();
  let target = -1;
  /** Share of the full size. */
  let shown = 0;
  /** From 0 over the head to 1 beside the legs. */
  let low = 0;
  let time = 0;

  /** Where the tip of the marker belongs. */
  const findPlace = (person: Person, bird: Readonly<BirdState>, alpha: number) => {
    const { x, z, previousX, previousZ, yaw } = person;
    const seated = seatedShare(person);
    const behind = seated * SEAT_BEHIND;
    place.set(
      previousX + (x - previousX) * alpha - Math.sin(yaw) * behind,
      drawnHeadHeight(person, seated) + ABOVE_HEAD,
      previousZ + (z - previousZ) * alpha + Math.cos(yaw) * behind,
    );
    const aside = (low * LOW_ASIDE) / Math.max(Math.hypot(bird.x - place.x, bird.z - place.z), LOW_ASIDE);
    place.x += (bird.x - place.x) * aside;
    place.z += (bird.z - place.z) * aside;
    place.y += (LOW_HEIGHT - place.y) * low;
  };

  return {
    object,
    update(attack, bird, people, camera, alpha, dt) {
      const isMarked = attack.phase !== 'peck' && attack.target >= 0;
      const wanted = bird.mode === 'walking' ? 1 : 0;
      low = object.visible ? low + (wanted - low) * catchUp(LOW_RESPONSE, dt) : wanted;
      if (isMarked && attack.target !== target) {
        target = attack.target;
        findPlace(people[target]!, bird, alpha);
        if (object.visible) offset.copy(object.position).sub(place);
        else offset.set(0, 0, 0);
      }
      shown += ((isMarked ? 1 : 0) - shown) * catchUp(SIZE_RESPONSE, dt);
      object.visible = target >= 0 && shown > HIDDEN_SIZE;
      if (!object.visible) {
        target = -1;
        return;
      }
      time = (time + dt * NODS_PER_SECOND) % 1;
      // While it shrinks it stays with the last person.
      findPlace(people[target]!, bird, alpha);
      offset.multiplyScalar(1 - catchUp(SLIDE_RESPONSE, dt));
      object.position.copy(place).add(offset);
      const size = shown * Math.max(SIZE.min, SIZE.perDistance * object.position.distanceTo(camera.position));
      object.scale.setScalar(size);
      object.quaternion.copy(camera.quaternion);
      // Only the drawn height; the slide starts from the place without it.
      object.matrixAutoUpdate = false;
      object.updateMatrix();
      object.matrix.elements[13]! += size * NOD * (0.5 + 0.5 * Math.cos(time * 2 * Math.PI));
      object.matrixWorldNeedsUpdate = true;
    },
  };
}
