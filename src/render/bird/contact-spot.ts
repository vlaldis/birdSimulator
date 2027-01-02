import * as THREE from 'three';
import type { Building } from '../../sim/city';
import { supportHeight } from '../../sim/collision';
import { STAND_HEIGHT, type BirdState } from '../../sim/flight';
import { waterHeight } from '../../sim/ground';
import { SMALL_OBJECT } from '../city/environment';
import type { BirdSpecies } from './species';

export interface ContactSpot {
  /** Belongs in the scene, not in the bird. */
  object: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  update(bird: Readonly<BirdState>): void;
}

const DARKNESS = 0.38;
/** Feet this high above the ground leave no spot, in metres. */
const FADE_HEIGHT = 0.5;

/**
 * A soft dark spot under a bird on or near the ground. It shows only in the shade of something else, where the bird
 * has no shadow of its own and would seem to float. On water it does float, and there is no spot.
 */
export function createContactSpot(species: BirdSpecies, solids: readonly Building[]): ContactSpot {
  const geometry = new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2);
  // Draws only where the surface lies in a shadow.
  const material = new THREE.ShadowMaterial({
    color: 0x10131c,
    // In the plane of the ground, above all its layers.
    polygonOffset: true,
    polygonOffsetFactor: -8,
    polygonOffsetUnits: -40,
    depthWrite: false,
  });
  // Looks past the bird, whose own shadow is not meant.
  material.defines = { [SMALL_OBJECT]: '' };
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 place;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nplace = position.xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 place;')
      .replace('#include <tonemapping_fragment>', 'gl_FragColor.a *= 1.0 - smoothstep(0.1, 1.0, length(place));');
  };
  const object = new THREE.Mesh(geometry, material);
  object.receiveShadow = true;
  object.scale.set(0.3 * species.length, 1, 0.42 * species.length);
  // Always drawn, if only invisibly: compiling its shader at the first landing would make the game stutter.
  object.frustumCulled = false;

  const water = solids.filter((solid) => solid.water);
  return {
    object,
    update({ x, y, z, yaw }) {
      const feet = y - STAND_HEIGHT;
      const ground = supportHeight(x, z, feet, solids);
      object.position.set(x, ground, z);
      object.rotation.y = -yaw;
      const isDry = ground > waterHeight(x, z, water);
      material.opacity = isDry ? DARKNESS * THREE.MathUtils.clamp(1 - (feet - ground) / FADE_HEIGHT, 0, 1) : 0;
    },
  };
}
