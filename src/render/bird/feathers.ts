import * as THREE from 'three';
import type { Building } from '../../sim/city';
import { supportHeight } from '../../sim/collision';
import { isAirborne, type BirdState } from '../../sim/flight';
import { addFeather, FacetBuilder } from './geometry';
import { somersaults } from './pose';
import type { BirdSpecies } from './species';

export interface LooseFeathers {
  /** Belongs in the scene, not in the bird. */
  object: THREE.Object3D;
  update(bird: Readonly<BirdState>, dt: number): void;
}

/** Each comes loose at the hit or at the landing, in a direction relative to the heading. */
const FEATHERS = [
  { when: 'falling', angle: 2.2, out: 1.6, up: 0.6 },
  { when: 'falling', angle: -2.5, out: 1.2, up: 1.4 },
  { when: 'walking', angle: 0.9, out: 1, up: 1.9 },
  { when: 'walking', angle: -0.7, out: 1.2, up: 1.4 },
] as const;
const LIFETIME = 3.5;
const FADE_TIME = 0.5;
const SINK_SPEED = 0.45;
/** Above the ground, in metres, so that the two do not flicker. */
const LYING_HEIGHT = 0.005;
/** How quickly the air stops a feather, per second. */
const DRAG = 4.5;
const SWAY_SPEED = 0.35;

/**
 * A few feathers that a hard hit knocks out of the bird and that flutter down to the street or a roof. Only for show. They are always drawn,
 * at size 0 while there are none, because the first hit would stutter if their shader was compiled only then.
 */
export function createLooseFeathers(species: BirdSpecies, solids: readonly Building[]): LooseFeathers {
  const length = 0.24 * species.length;
  const green = new THREE.Color(species.colors.coverts);
  const navy = new THREE.Color(species.colors.flightFeathers).lerp(new THREE.Color(species.colors.tailTip), 0.4);
  const builder = new FacetBuilder();
  addFeather(builder, {
    root: [0, 0, -length / 2],
    angle: 0,
    length,
    width: 0.3 * length,
    droop: -0.2,
    top: (along) => (along < 0.4 ? green : navy),
    bottom: (along) => (along < 0.4 ? green : navy),
  });
  const object = new THREE.InstancedMesh(
    builder.build(),
    new THREE.MeshLambertMaterial({ vertexColors: true }),
    FEATHERS.length,
  );
  // They move away from the place that the bounds would be computed for.
  object.frustumCulled = false;

  const feathers = FEATHERS.map((plan) => ({
    ...plan,
    age: LIFETIME,
    position: new THREE.Vector3(),
    velocity: new THREE.Vector3(),
  }));
  const place = new THREE.Object3D();
  let mode: BirdState['mode'] | undefined;
  /** Whether the current or the last fall is more than a stumble. */
  let hard = false;

  const release = (bird: Readonly<BirdState>) => {
    for (const feather of feathers) {
      if (feather.when !== bird.mode) continue;
      const direction = bird.yaw + feather.angle;
      feather.age = 0;
      feather.position.set(bird.x, bird.y, bird.z);
      feather.velocity.set(Math.sin(direction) * feather.out, feather.up, -Math.cos(direction) * feather.out);
    }
  };

  return {
    object,
    update(bird, dt) {
      if (bird.mode !== mode) {
        const hit = mode !== undefined && isAirborne(mode) && bird.mode === 'falling';
        const landed = mode === 'falling' && bird.mode === 'walking';
        if (bird.mode === 'falling') hard = somersaults(bird.landsIn, mode) > 0;
        mode = bird.mode;
        if (hard && (hit || landed)) release(bird);
      }

      const slowing = Math.exp(-DRAG * dt);
      feathers.forEach((feather, i) => {
        feather.age += dt;
        const { age, position, velocity } = feather;
        // Of the place below the feather, which may have drifted over the edge of a roof.
        const floor =
          age < LIFETIME ? supportHeight(position.x, position.z, position.y, solids) + LYING_HEIGHT : -Infinity;
        if (position.y > floor) {
          const sway = Math.cos(age * 5 + i) * SWAY_SPEED;
          velocity.multiplyScalar(slowing);
          velocity.y -= SINK_SPEED * (1 - slowing);
          position.addScaledVector(velocity, dt);
          position.x += Math.cos(i * 2) * sway * dt;
          position.z += Math.sin(i * 2) * sway * dt;
          position.y = Math.max(position.y, floor);
          // Rocks with the sway and tumbles while it is still quick.
          const quick = Math.exp(-3 * age);
          place.rotation.set(0.5 * Math.sin(age * 5 + i) + 9 * quick, i * 2 + age, 0.4 * Math.cos(age * 5 + i));
        } else place.rotation.set(0, i * 2, 0);
        place.position.copy(position);
        place.scale.setScalar(THREE.MathUtils.clamp((LIFETIME - age) / FADE_TIME, 0, 1));
        place.updateMatrix();
        object.setMatrixAt(i, place.matrix);
      });
      object.instanceMatrix.needsUpdate = true;
    },
  };
}
