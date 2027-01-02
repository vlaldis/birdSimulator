import * as THREE from 'three';
import type { Building } from '../sim/city';
import type { BuildingDesign } from '../sim/city-design';
import type { BirdState } from '../sim/flight';
import type { Furniture } from '../sim/furniture';
import type { LookIntent } from '../sim/look';
import { TAIL } from '../sim/poop';
import { RIVER } from '../sim/river';
import type { Attack, Landing, Score, StreetLife } from '../sim/street-life';
import { createAimVeil } from './attack/aim-veil';
import { createTargetMarker } from './attack/target-marker';
import { createContactSpot } from './bird/contact-spot';
import { createLooseFeathers } from './bird/feathers';
import { createFloating } from './bird/floating';
import { createBird } from './bird/model';
import { NANDAY } from './bird/species';
import { createStrike, readStrike, turnOf } from './bird/strike';
import { CAMERA_NEAR, createChaseCamera, type ChasePose } from './chase-camera';
import { createBuildings, NEAR_DISTANCE } from './city/buildings';
import { addSmallShadows, createEnvironment } from './city/environment';
import { createFurniture } from './city/furniture';
import { createGround } from './city/ground';
import { castersOf, createRiver } from './city/river';
import { createLookAround } from './look-around';
import { createPeopleView } from './people/people';
import { createAimBadge } from './poop/aim-badge';
import { createPoopView } from './poop/poop';
import { createSplatCam } from './poop/splat-cam';

/** More detail than this is hard to see and costs too much on an integrated GPU. */
const MAX_PIXEL_RATIO = 1.5;
/** The ring fades between these heights of the bird above it, in metres. A drop from below 1.5 m is not drawn to people and hardly hits anybody. */
const NO_RING_HEIGHT = 1;
const FULL_RING_HEIGHT = 1.5;

/** What one picture shows. */
export interface Picture {
  /** Between the last two steps, by `alpha`. */
  bird: BirdState;
  /** After the last step, like `life`. */
  score: Score;
  /** What this player's beak is doing. */
  attack: Attack;
  life: StreetLife;
  /** Where a drop released now would land; null hides the marker. */
  landing: Landing | null;
  /** How far this picture is from the step before the last (0) to the last one (1). */
  alpha: number;
  /** Seconds since the last picture. */
  frameSeconds: number;
  look: LookIntent;
  /** Height in CSS pixels at the bottom of the window that the hint covers. */
  covered: number;
}

/**
 * The bird and the people in the city. `solids` is everything the bird collides with, `cameraSolids` what the camera has
 * to stay out of. Drawing returns the camera's place.
 */
export function createView(
  container: HTMLElement,
  designs: readonly BuildingDesign[],
  furniture: readonly Furniture[],
  solids: readonly Building[],
  cameraSolids: readonly Building[],
): (picture: Picture) => ChasePose {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  container.append(renderer.domElement);

  const scene = new THREE.Scene();
  const environment = createEnvironment(scene, renderer);
  const city = createBuildings(designs, NEAR_DISTANCE, castersOf(RIVER));
  const river = createRiver(RIVER);
  const street = createFurniture(furniture);
  scene.add(createGround(designs.map(({ building }) => building), RIVER), river.object, city.object, street.object);

  const bird = createBird(NANDAY);
  addSmallShadows(bird.object);
  const feathers = createLooseFeathers(NANDAY, solids);
  feathers.object.receiveShadow = true;
  const spot = createContactSpot(NANDAY, solids);
  const people = createPeopleView();
  const poop = createPoopView();
  const targetMarker = createTargetMarker();
  scene.add(bird.object, feathers.object, spot.object, people.object, poop.object, targetMarker.object);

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
  const follow = createChaseCamera(cameraSolids);

  const aimBadge = createAimBadge(container);
  const veilAim = createAimVeil();
  /** Where the next drop would land and the marker of the next attack, which foliage may not hide. */
  const landingPlace = new THREE.Vector3();
  const marks: (THREE.Vector3 | null)[] = [null, null];
  let shown: Picture;
  const splatCam = createSplatCam({
    container,
    solids,
    hidden: [...environment.backdrop, bird.object, feathers.object, spot.object, poop.marker, targetMarker.object],
    prepare(closeUp) {
      people.update(shown.life.people, closeUp, shown.alpha, 0);
      city.update(closeUp.position, undefined, 'simple');
      street.update(closeUp, closeUp.position, 0);
    },
  });

  // All at once, which the graphics driver does in parallel; otherwise the first picture waits for one after another.
  renderer.compile(scene, camera);

  const strike = createStrike();
  const float = createFloating(solids);
  return (picture) => {
    shown = picture;
    const { bird: state, score, attack, life, landing, alpha, frameSeconds, look, covered } = picture;
    const { lift, roll } = float(state, frameSeconds);
    bird.object.position.set(state.x, state.y + lift, state.z);
    readStrike(attack, state, life.people, alpha, strike);
    bird.object.rotation.y = -state.yaw - turnOf(strike);
    bird.object.rotation.z = roll;
    bird.update(state, frameSeconds, strike);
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
    people.update(life.people, camera, alpha, frameSeconds, bird.object.position);
    poop.update(life, landing, frameSeconds, alpha, bird.heightBehind(TAIL));
    camera.updateMatrixWorld();
    targetMarker.update(attack, state, life.people, camera, alpha, frameSeconds);
    marks[0] = landing && landingPlace.copy(landing);
    marks[1] = targetMarker.object.visible ? targetMarker.object.position : null;
    street.update(camera, bird.object.position, frameSeconds, marks);
    river.update(life.ripples, frameSeconds, alpha);
    const veil = veilAim(attack, frameSeconds);
    const badge = aimBadge.update(poop.aim, camera, covered, frameSeconds, veil);
    // Close to the surface the ring would fill the picture around a landing bird.
    const near = landing ? 1 - THREE.MathUtils.smoothstep(state.y - landing.y, NO_RING_HEIGHT, FULL_RING_HEIGHT) : 0;
    poop.fadeMarker(Math.max(badge, near, veil));
    renderer.render(scene, camera);
    splatCam.update(life, score, attack, state, alpha);
    splatCam.render(renderer, scene);
    return pose;
  };
}
