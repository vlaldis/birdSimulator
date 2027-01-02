import * as THREE from 'three';
import type { Building } from '../../sim/city';
import { groundHeight } from '../../sim/collision';
import { isAirborne, type BirdState } from '../../sim/flight';
import type { Attack, Person, Score, StreetLife } from '../../sim/street-life';
import { CAMERA_NEAR } from '../chase-camera';
import { createCloseUp, SHOW_TIME, type CloseUp } from './close-up';

export interface SplatCam {
  /**
   * Shows the person whom this player just hit, or else the one whom they just pecked. Call it after the step, before
   * `render`.
   */
  update(life: StreetLife, score: Readonly<Score>, attack: Readonly<Attack>, bird: Readonly<BirdState>, alpha: number): void;
  /** Draws the panel over the finished picture, if it is open. */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene): void;
}

export interface SplatCamOptions {
  readonly container: HTMLElement;
  /** What may not stand between the camera and the person. */
  readonly solids: readonly Building[];
  /** Left out of the panel to save draw calls: sky, clouds, the bird, the landing marker. */
  readonly hidden: readonly THREE.Object3D[];
  /** Prepares what depends on the camera, such as the detail of people and buildings. */
  prepare(camera: THREE.PerspectiveCamera): void;
}

const SLIDE_TIME = 0.14;

/** Directions to choose from, evenly around the victim. */
const ANGLES = 16;
/** A walker this close to the line of sight is in the way, in metres. */
const WALKER_ROOM = 0.5;
/** Another walker in the way is as bad as a face turned away by this much more, in radians. */
const WALKER_COST = 2;
/** Moments after the hit at which walkers are checked, in seconds. */
const MOMENTS = [0, 0.5, 1, 1.5, 2];
/** Looks down steeply enough to leave out the sky and the far end of the street. */
const DISTANCE = 2.3;
const HEIGHT = 2.75;
const TARGET_HEIGHT = 1.15;
/** Moves closer by this share while the panel is open. */
const ZOOM = 0.08;
const FIELD_OF_VIEW = 46;
/** As far as the street in the picture reaches. What lies behind would only cost draw calls. */
const FAR = 15;
/** Where to look for water in the picture: this far from the camera, and this far aside in radians. */
const WATER_DISTANCES = [1, 3, 5, 7, 9, 11, 13, 15];
const WATER_ASIDE = [-0.4, -0.2, 0, 0.2, 0.4];
/** Kept free around the line of sight, in metres. Less than people keep from walls. */
const MARGIN = 0.3;
/** Where the bird will be when the person looks for it, in seconds. */
const LOOK_AHEAD = 1.5;

/** Share of the smaller side of the window, and the limits in CSS pixels. */
const SIZE = { share: 0.36, min: 170, max: 420 };
const EDGE = 20;
/** Below the name of the player. */
const TOP = 62;
const BORDER = 6;
/** How far the picture reaches under the border, which has rounded corners. */
const TUCK = 2;

const STYLE = `
  position: fixed; top: 0; right: 0; box-sizing: border-box; display: none;
  border: ${BORDER}px solid #fffaf0; border-radius: 18px; box-shadow: 0 6px 0 rgb(24 38 52 / 35%);
  pointer-events: none; user-select: none;
`;
const LABEL_STYLE = `
  position: absolute; left: 50%; bottom: -20px; transform: translateX(-50%) rotate(-3deg);
  padding: 2px 16px 4px; border-radius: 12px;
  font: 900 24px/1.2 system-ui, sans-serif; letter-spacing: 1px;
`;
/** Yellow is for a hit that counts, as in the score; the other one is the colour of the mark over the target. */
const LABELS: Record<NonNullable<CloseUp['kind']>, { text: string; background: string; color: string }> = {
  splat: { text: 'SPLAT!', background: '#ffd60a', color: '#18263a' },
  peck: { text: 'EEEK!', background: '#ff4f5e', color: '#fff' },
};

/** Whether the straight line between two points passes a box, grown by the margin. Water always lies lower. */
function isBlocked(from: THREE.Vector3, to: THREE.Vector3, { x, z, width, depth, height, base = -Infinity }: Building): boolean {
  let enter = 0;
  let leave = 1;
  const clip = (start: number, end: number, min: number, max: number) => {
    const way = end - start;
    if (Math.abs(way) < 1e-9) {
      if (start <= min || start >= max) leave = -1;
      return;
    }
    enter = Math.max(enter, Math.min((min - start) / way, (max - start) / way));
    leave = Math.min(leave, Math.max((min - start) / way, (max - start) / way));
  };
  clip(from.x, to.x, x - width / 2 - MARGIN, x + width / 2 + MARGIN);
  clip(from.z, to.z, z - depth / 2 - MARGIN, z + depth / 2 + MARGIN);
  clip(from.y, to.y, base - MARGIN, height + MARGIN);
  return enter < leave;
}

const eye = new THREE.Vector3();
const head = new THREE.Vector3();

/** Writes the place of the camera at this angle around a person; angles are measured like the yaw. */
function place(x: number, z: number, angle: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(x + Math.sin(angle) * DISTANCE, HEIGHT, z - Math.cos(angle) * DISTANCE);
}

/** How often another person who walks straight on is between the victim and the camera. */
function countWalkers(victim: Person, people: readonly Person[], camera: THREE.Vector3): number {
  const wayX = (camera.x - victim.x) / DISTANCE;
  const wayZ = (camera.z - victim.z) / DISTANCE;
  let count = 0;
  for (const person of people) {
    if (person === victim || Math.abs(person.x - victim.x) > 8 || Math.abs(person.z - victim.z) > 8) continue;
    const speed = person.reaction === 'none' ? person.speed : 0;
    for (const moment of MOMENTS) {
      const x = person.x + Math.sin(person.yaw) * speed * moment - victim.x;
      const z = person.z - Math.cos(person.yaw) * speed * moment - victim.z;
      const along = THREE.MathUtils.clamp(x * wayX + z * wayZ, 0, DISTANCE);
      if (Math.hypot(x - wayX * along, z - wayZ * along) < WALKER_ROOM) count++;
    }
  }
  return count;
}

/** Between two directions, from 0 to PI. */
const angleBetween = (a: number, b: number) => Math.acos(THREE.MathUtils.clamp(Math.cos(a - b), -1, 1));

/**
 * The direction from the victim to the camera that shows the face best, both now and later, when the victim has turned
 * to the bird. Never through a building, and without other people in front if possible.
 */
export function chooseAngle(victim: Person, toBird: number, people: readonly Person[], solids: readonly Building[]): number {
  let best = toBird;
  let lowestCost = Infinity;
  head.set(victim.x, TARGET_HEIGHT, victim.z);
  for (let i = 0; i < ANGLES; i++) {
    const angle = toBird + (i / ANGLES) * 2 * Math.PI;
    const now = angleBetween(angle, victim.yaw);
    const later = angleBetween(angle, toBird);
    place(victim.x, victim.z, angle, eye);
    const walkers = countWalkers(victim, people, eye) / MOMENTS.length;
    // The worse view counts more, so that neither is from behind if it can be avoided.
    const cost = Math.max(now, later) + 0.3 * Math.min(now, later) + (walkers > 0 ? WALKER_COST * (0.5 + walkers) : 0);
    if (cost >= lowestCost || solids.some((solid) => isBlocked(head, eye, solid))) continue;
    best = angle;
    lowestCost = cost;
  }
  return best;
}

/**
 * How far the camera has to see at this angle around a person. Water lies lower than the street, so more of it is in the
 * picture.
 */
export function viewDistance(x: number, z: number, angle: number, water: readonly Building[]): number {
  place(x, z, angle, eye);
  let ground = 0;
  for (const aside of WATER_ASIDE) {
    for (const distance of WATER_DISTANCES) {
      const pointX = eye.x - Math.sin(angle + aside) * distance;
      const pointZ = eye.z + Math.cos(angle + aside) * distance;
      ground = Math.min(ground, groundHeight(pointX, pointZ, water));
    }
  }
  return (FAR * (HEIGHT - ground)) / HEIGHT;
}

/** From 0, hidden, to 1, in place. A panel that was still open at the hit goes on from where it was, `from`. */
export function slideAt(age: number, from = 0): number {
  const share = THREE.MathUtils.clamp(Math.min(age, SHOW_TIME - age) / SLIDE_TIME, 0, 1);
  const slide = share * (2 - share);
  return age < SHOW_TIME / 2 ? Math.max(from, slide) : slide;
}

/** A small picture in the top right corner of the person who was just hit, whom the bird has already passed. */
export function createSplatCam({ container, solids, hidden, prepare }: SplatCamOptions): SplatCam {
  const frame = document.createElement('div');
  frame.dataset['testid'] = 'splat-cam';
  frame.style.cssText = STYLE;
  const label = document.createElement('div');
  label.style.cssText = LABEL_STYLE;
  frame.append(label);
  container.append(frame);

  // The near plane of the game camera: layers in the walls are spaced for it, and would flicker with another one.
  const camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 1, CAMERA_NEAR, FAR);
  const background = new THREE.Color(0xf1e2c8);
  const previousClear = new THREE.Color();
  const wasVisible: boolean[] = [];
  const water = solids.filter((solid) => solid.water);
  const findCloseUp = createCloseUp();
  let shot = 0;
  let angle = 0;
  /** Share of the panel that is on the screen. */
  let shown = 0;
  /** The same when the person in it came in. */
  let shownBefore = 0;

  return {
    update({ people }, score, attack, bird, alpha) {
      const closeUp = findCloseUp(people, score, attack);
      const { kind, person, age } = closeUp;
      if (!kind || !person) {
        shown = 0;
        frame.style.display = 'none';
        return;
      }
      const x = person.previousX + (person.x - person.previousX) * alpha;
      const z = person.previousZ + (person.z - person.previousZ) * alpha;
      if (shot !== closeUp.shot) {
        shot = closeUp.shot;
        shownBefore = shown;
        const { text, background, color } = LABELS[kind];
        frame.dataset['kind'] = kind;
        label.textContent = text;
        label.style.background = background;
        label.style.color = color;
        const ahead = isAirborne(bird.mode) ? bird.speed * LOOK_AHEAD : 0;
        const birdX = bird.x + Math.sin(bird.yaw) * ahead;
        const birdZ = bird.z - Math.cos(bird.yaw) * ahead;
        // Neither somebody who is startled nor somebody from a bench turns to the bird.
        const facing = kind === 'splat' && person.seat < 0 ? Math.atan2(birdX - x, z - birdZ) : person.yaw;
        angle = chooseAngle(person, facing, people, solids);
        camera.far = viewDistance(x, z, angle, water);
        camera.updateProjectionMatrix();
      }
      shown = slideAt(age, shownBefore);
      place(x, z, angle, camera.position);
      head.set(x, TARGET_HEIGHT, z);
      camera.position.lerp(head, ZOOM * (age / SHOW_TIME));
      camera.lookAt(head);
    },
    render(renderer, scene) {
      if (shown <= 0) return;
      const canvas = renderer.domElement;
      const width = canvas.clientWidth || canvas.width / renderer.getPixelRatio();
      const height = canvas.clientHeight || canvas.height / renderer.getPixelRatio();
      const size = Math.round(THREE.MathUtils.clamp(Math.min(width, height) * SIZE.share, SIZE.min, SIZE.max));
      const left = Math.round(width - (size + EDGE) * shown);
      frame.style.display = 'block';
      frame.style.width = frame.style.height = `${size}px`;
      frame.style.transform = `translate(${left + size - width}px, ${TOP}px)`;

      hidden.forEach((object, i) => {
        wasVisible[i] = object.visible;
        object.visible = false;
      });
      prepare(camera);
      const inset = BORDER - TUCK;
      const picture = size - 2 * inset;
      const { autoUpdate } = renderer.shadowMap;
      const clearAlpha = renderer.getClearAlpha();
      renderer.getClearColor(previousClear);
      // The shadows of the main picture also cover the victim.
      renderer.shadowMap.autoUpdate = false;
      renderer.setClearColor(background, 1);
      renderer.setViewport(left + inset, height - TOP - size + inset, picture, picture);
      renderer.setScissor(left + inset, height - TOP - size + inset, picture, picture);
      renderer.setScissorTest(true);
      renderer.render(scene, camera);
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, width, height);
      renderer.setClearColor(previousClear, clearAlpha);
      renderer.shadowMap.autoUpdate = autoUpdate;
      hidden.forEach((object, i) => (object.visible = wasVisible[i]!));
    },
  };
}
