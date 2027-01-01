import * as THREE from 'three';
import type { Building } from '../../sim/city';
import type { BirdState } from '../../sim/flight';
import type { Person, StreetLife } from '../../sim/street-life';
import { CAMERA_NEAR } from '../chase-camera';

export interface SplatCam {
  /** Shows the last person hit for a moment. Call it after the step, before `render`. */
  update(life: StreetLife, bird: Readonly<BirdState>, alpha: number, dt: number): void;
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

/** Seconds after the hit. */
export const SHOW_TIME = 2;
const SLIDE_TIME = 0.14;

/**
 * Angles to try between the line from the person to the bird and the camera. Not straight at the face, because a fist
 * would hide it. Beside a wall one of the last two is always free.
 */
const ANGLES = [0.45, -0.45, 0.95, -0.95, 1.4, -1.4, 1.75, -1.75];
/** Looks down steeply enough to leave out the sky and the far end of the street. */
const DISTANCE = 2.3;
const HEIGHT = 2.75;
const TARGET_HEIGHT = 1.15;
/** Moves closer by this share while the panel is open. */
const ZOOM = 0.08;
const FIELD_OF_VIEW = 46;
/** As far as the street in the picture reaches. What lies behind would only cost draw calls. */
const FAR = 15;
/** Kept free around the line of sight, in metres. Less than people keep from walls. */
const MARGIN = 0.3;
/** Where the bird will be when the person looks for it, in seconds. */
const LOOK_AHEAD = 1.5;

/** Share of the smaller side of the window, and the limits in CSS pixels. */
const SIZE = { share: 0.36, min: 170, max: 420 };
const EDGE = 20;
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
  padding: 2px 16px 4px; border-radius: 12px; background: #ffd60a; color: #18263a;
  font: 900 24px/1.2 system-ui, sans-serif; letter-spacing: 1px;
`;

/** Whether the straight line between two points passes a box, grown by the margin. */
function isBlocked(from: THREE.Vector3, to: THREE.Vector3, { x, z, width, depth, height }: Building): boolean {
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
  clip(from.y, to.y, -1, height + MARGIN);
  return enter < leave;
}

const eye = new THREE.Vector3();
const head = new THREE.Vector3();

/** Writes the place of the camera at this angle around a person; angles are measured like the yaw. */
function place(x: number, z: number, angle: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(x + Math.sin(angle) * DISTANCE, HEIGHT, z - Math.cos(angle) * DISTANCE);
}

/** The first direction from the person to the camera without a building in between, beside the one to the bird. */
export function chooseAngle({ x, z }: Pick<Person, 'x' | 'z'>, toBird: number, solids: readonly Building[]): number {
  head.set(x, TARGET_HEIGHT, z);
  for (const aside of ANGLES) {
    place(x, z, toBird + aside, eye);
    if (!solids.some((solid) => isBlocked(head, eye, solid))) return toBird + aside;
  }
  return toBird + ANGLES[0]!;
}

/** From 0, hidden, to 1, in place. */
export function slideAt(age: number): number {
  const share = THREE.MathUtils.clamp(Math.min(age, SHOW_TIME - age) / SLIDE_TIME, 0, 1);
  return share * (2 - share);
}

/** A small picture in the top right corner of the person who was just hit, whom the bird has already passed. */
export function createSplatCam({ container, solids, hidden, prepare }: SplatCamOptions): SplatCam {
  const frame = document.createElement('div');
  frame.dataset['testid'] = 'splat-cam';
  frame.style.cssText = STYLE;
  const label = document.createElement('div');
  label.style.cssText = LABEL_STYLE;
  label.textContent = 'SPLAT!';
  frame.append(label);
  container.append(frame);

  // The near plane of the game camera: layers in the walls are spaced for it, and would flicker with another one.
  const camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 1, CAMERA_NEAR, FAR);
  const background = new THREE.Color(0xf1e2c8);
  const previousClear = new THREE.Color();
  const wasVisible: boolean[] = [];
  let victim = -1;
  let hits = 0;
  let angle = 0;
  /** Share of the panel that is on the screen. */
  let shown = 0;

  return {
    update({ people, score }, bird, alpha) {
      const open = score.lastHitPerson >= 0 && score.lastHitAge < SHOW_TIME;
      // Ids are positions in the list unless somebody reorders it.
      const person = open ? findPerson(people, score.lastHitPerson) : undefined;
      shown = person ? slideAt(score.lastHitAge) : 0;
      if (!person) {
        frame.style.display = 'none';
        return;
      }
      const x = person.previousX + (person.x - person.previousX) * alpha;
      const z = person.previousZ + (person.z - person.previousZ) * alpha;
      if (victim !== person.id || hits !== score.hits) {
        victim = person.id;
        hits = score.hits;
        const ahead = bird.mode === 'flying' ? bird.speed * LOOK_AHEAD : 0;
        const birdX = bird.x + Math.sin(bird.yaw) * ahead;
        const birdZ = bird.z - Math.cos(bird.yaw) * ahead;
        angle = chooseAngle(person, Math.atan2(birdX - x, z - birdZ), solids);
      }
      place(x, z, angle, camera.position);
      head.set(x, TARGET_HEIGHT, z);
      camera.position.lerp(head, ZOOM * (score.lastHitAge / SHOW_TIME));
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
      frame.style.transform = `translate(${left + size - width}px, ${EDGE}px)`;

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
      renderer.setViewport(left + inset, height - EDGE - size + inset, picture, picture);
      renderer.setScissor(left + inset, height - EDGE - size + inset, picture, picture);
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

function findPerson(people: readonly Person[], id: number): Person | undefined {
  const person = people[id];
  return person?.id === id ? person : people.find((other) => other.id === id);
}
