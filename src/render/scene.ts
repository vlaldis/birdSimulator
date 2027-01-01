import * as THREE from 'three';
import type { Building } from '../sim/city';
import type { BuildingDesign } from '../sim/city-design';
import type { BirdState } from '../sim/flight';
import type { LookIntent } from '../sim/look';
import { createContactSpot } from './bird/contact-spot';
import { createLooseFeathers } from './bird/feathers';
import { createBird } from './bird/model';
import { NANDAY } from './bird/species';
import { CAMERA_NEAR, createChaseCamera, type ChasePose } from './chase-camera';
import { createBuildings } from './city/buildings';
import { addSmallShadows, createEnvironment } from './city/environment';
import { createGround } from './city/ground';
import { createLookAround } from './look-around';

/** More detail than this is hard to see and costs too much on an integrated GPU. */
const MAX_PIXEL_RATIO = 1.5;

/** The bird in the city. `solids` is everything the camera has to stay out of. Drawing returns the camera's place. */
export function createView(
  container: HTMLElement,
  designs: readonly BuildingDesign[],
  solids: readonly Building[],
): (state: BirdState, frameSeconds: number, look: LookIntent) => ChasePose {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  container.append(renderer.domElement);

  const scene = new THREE.Scene();
  const environment = createEnvironment(scene, renderer);
  const city = createBuildings(designs);
  scene.add(createGround(designs.map(({ building }) => building)), city.object);

  const bird = createBird(NANDAY);
  addSmallShadows(bird.object);
  const feathers = createLooseFeathers(NANDAY, solids);
  feathers.object.receiveShadow = true;
  const spot = createContactSpot(NANDAY, solids);
  scene.add(bird.object, feathers.object, spot.object);

  const camera = new THREE.PerspectiveCamera(65, 1, CAMERA_NEAR, 600);
  const resize = () => {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  };
  window.addEventListener('resize', resize);
  resize();

  const lookAround = createLookAround();
  const follow = createChaseCamera(solids);

  return (state, frameSeconds, look) => {
    bird.object.position.set(state.x, state.y, state.z);
    bird.object.rotation.y = -state.yaw;
    bird.update(state, frameSeconds);
    feathers.update(state, frameSeconds);
    spot.update(state);
    const angles = lookAround(look, state, frameSeconds);
    const pose = follow(state, frameSeconds, angles);
    const { position, target } = pose;
    camera.position.set(position.x, position.y, position.z);
    camera.lookAt(target.x, target.y, target.z);
    city.update(camera.position, bird.object.position);
    // Shadows are needed where the player looks, which is not always ahead of the bird.
    environment.update(state.x, state.z, state.yaw + angles.yaw);
    renderer.render(scene, camera);
    return pose;
  };
}
