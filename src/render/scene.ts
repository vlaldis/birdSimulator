import * as THREE from 'three';
import type { Building } from '../sim/city';
import type { BuildingDesign } from '../sim/city-design';
import type { BirdState } from '../sim/flight';
import { createContactSpot } from './bird/contact-spot';
import { createLooseFeathers } from './bird/feathers';
import { createBird } from './bird/model';
import { NANDAY } from './bird/species';
import { CAMERA_NEAR, createChaseCamera } from './chase-camera';
import { createBuildings } from './city/buildings';
import { addSmallShadows, createEnvironment } from './city/environment';
import { createGround } from './city/ground';

/** More detail than this is hard to see and costs too much on an integrated GPU. */
const MAX_PIXEL_RATIO = 1.5;

/** The bird in the city. `solids` is everything the camera has to stay out of. */
export function createView(
  container: HTMLElement,
  designs: readonly BuildingDesign[],
  solids: readonly Building[],
): (state: BirdState, frameSeconds: number) => void {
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

  const follow = createChaseCamera(solids);

  return (state, frameSeconds) => {
    bird.object.position.set(state.x, state.y, state.z);
    bird.object.rotation.y = -state.yaw;
    bird.update(state, frameSeconds);
    feathers.update(state, frameSeconds);
    spot.update(state);
    const { position, target } = follow(state, frameSeconds);
    camera.position.set(position.x, position.y, position.z);
    camera.lookAt(target.x, target.y, target.z);
    city.update(camera.position, bird.object.position);
    environment.update(state.x, state.z, state.yaw);
    renderer.render(scene, camera);
  };
}
