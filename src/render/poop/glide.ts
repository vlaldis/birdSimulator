import * as THREE from 'three';

/** Follows the landing exactly, except that it slides over instead of jumping, for example from a roof to the street. */
export interface Glide {
  readonly place: THREE.Vector3;
  readonly turn: THREE.Quaternion;
  update(place: THREE.Vector3, turn: THREE.Quaternion, dt: number): void;
  /** The next update starts right at its place. */
  reset(): void;
}

/** More than this beside the expected place is a jump, in metres. Less comes from steering. */
const JUMP = 0.3;
/** How quickly it catches up after a jump, per second. */
const RESPONSE = 14;

export function createGlide(): Glide {
  const place = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  const last = new THREE.Vector3();
  const expected = new THREE.Vector3();
  const velocity = new THREE.Vector3();
  /** From the landing to where it is drawn. */
  const offset = new THREE.Vector3();
  let started = false;
  let velocityKnown = false;
  return {
    place,
    turn,
    update(to, toTurn, dt) {
      if (!started) {
        started = true;
        velocityKnown = false;
        offset.set(0, 0, 0);
        turn.copy(toTurn);
      } else if (dt > 0) {
        const left = Math.exp(-RESPONSE * dt);
        expected.copy(last).addScaledVector(velocity, dt);
        offset.multiplyScalar(left);
        turn.slerp(toTurn, 1 - left);
        if (velocityKnown && expected.distanceTo(to) > JUMP) {
          offset.add(expected).sub(to);
          // The landing may move differently from now on, such as together with a person.
          velocityKnown = false;
        } else {
          velocity.subVectors(to, last).divideScalar(dt);
          velocityKnown = true;
        }
      }
      last.copy(to);
      place.copy(to).add(offset);
    },
    reset() {
      started = false;
    },
  };
}
