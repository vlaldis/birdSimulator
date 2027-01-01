import * as THREE from 'three';

interface Mark {
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
}

const normal = new THREE.Vector3();
const down = new THREE.Vector3();
const side = new THREE.Vector3();
const basis = new THREE.Matrix4();

/**
 * Turns something drawn flat on y = 0 to lie on a surface with this unit normal. On a wall its +Z points down, so that
 * drips run the right way; on flat ground `turn` in radians chooses the direction.
 */
export function layOnSurface({ nx, ny, nz }: Mark, turn: number, out: THREE.Quaternion): THREE.Quaternion {
  normal.set(nx, ny, nz);
  if (Math.abs(ny) > 0.9) down.set(Math.sin(turn), 0, Math.cos(turn));
  else down.set(0, -1, 0);
  down.addScaledVector(normal, -down.dot(normal)).normalize();
  side.crossVectors(normal, down);
  return out.setFromRotationMatrix(basis.makeBasis(side, normal, down));
}
