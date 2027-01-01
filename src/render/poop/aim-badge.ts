import * as THREE from 'three';
import type { Aim } from './marker';

export interface AimBadge {
  /**
   * `covered` is the height in CSS pixels at the bottom of the window where something lies over the picture. Returns
   * how far the badge has taken over from the ring: 0 when only the ring shows, 1 when only the badge does.
   */
  update(aim: Aim, camera: THREE.PerspectiveCamera, covered: number, dt: number): number;
}

/** Where to draw the badge, in CSS pixels from the middle of the window, to the right and down. */
export interface BadgePlace {
  x: number;
  y: number;
  /** Direction of the landing on the screen in radians, clockwise from the right. */
  angle: number;
  /** How far the landing is beyond the edge; negative when it is in the free part of the window. */
  outside: number;
}

/** Half the size of the badge with its arrow, in CSS pixels. */
const HALF = 32;
/** From the middle of the badge to the sides and the top of the window. */
const EDGE = 48;
/** From the middle of the badge to the bottom or the hint there. */
const BOTTOM_EDGE = 44;
/**
 * The badge takes over when the landing is this far beyond the edge, and the ring when it is as far inside. In between
 * nothing changes, so that a landing near the edge does not switch back and forth.
 */
export const HANDOVER = 12;
/** Seconds for the change, in which both can be seen. */
const HANDOVER_TIME = 0.12;
/** The badge stays in the lower part of the window even above a tall hint. */
const MAX_COVERED = 0.3;
/** How quickly the badge moves when the hint comes or goes, per second. */
const RESPONSE = 8;
const BRIGHT_SIZE = 1.3;

/** Places the badge on the landing, or where the line to it leaves the free part of the window. */
export function placeBadge(
  /** In the space of the camera, which looks along -Z. */
  landing: Readonly<THREE.Vector3>,
  /** Half the width and height of the picture at a distance of 1. */
  lens: { readonly x: number; readonly y: number },
  width: number,
  height: number,
  covered: number,
  out: BadgePlace,
): BadgePlace {
  const depth = -landing.z;
  const x = (landing.x / lens.x) * (width / 2);
  const y = (-landing.y / lens.y) * (height / 2);
  const bottom = height / 2 - Math.min(covered, height * MAX_COVERED) - BOTTOM_EDGE;
  const side = width / 2 - EDGE;
  const edge = Math.min(side / Math.abs(x), (y > 0 ? bottom : height / 2 - EDGE) / Math.abs(y));
  const seen = depth > 0 && 1 / depth <= edge;
  const scale = seen ? 1 / depth : edge;
  out.x = x * scale;
  out.y = y * scale;
  out.angle = Math.atan2(y, x);
  out.outside = depth > 0 ? Math.hypot(x, y) * (1 / depth - edge) : Infinity;
  return out;
}

/** Decides whether the ring or the badge shows the landing, and changes between them in a moment. */
export interface Handover {
  /** Returns 0 when only the ring shows, 1 when only the badge does. */
  update(outside: number, dt: number): number;
  /** The next update starts with one of them at once. */
  reset(): void;
}

export function createHandover(): Handover {
  let started = false;
  let badge = false;
  let share = 0;
  return {
    update(outside, dt) {
      if (Math.abs(outside) > HANDOVER) badge = outside > 0;
      const change = started ? dt / HANDOVER_TIME : 1;
      started = true;
      share = THREE.MathUtils.clamp(share + (badge ? change : -change), 0, 1);
      return share;
    },
    reset() {
      started = badge = false;
    },
  };
}

const SVG = `
  <svg width="${HALF * 2}" height="${HALF * 2}" viewBox="-32 -32 64 64" fill="none" stroke-linejoin="round" stroke-linecap="round">
    <ellipse rx="17" ry="11" stroke="#18263a" stroke-opacity="0.55" stroke-width="8"/>
    <ellipse rx="17" ry="11" stroke="currentColor" stroke-width="4"/>
    <path d="M22-7 29 0 22 7Z" fill="currentColor" stroke="#18263a" stroke-opacity="0.55" stroke-width="2"/>
  </svg>`;
const STYLE = `
  position: fixed; left: 50%; top: 50%; width: ${HALF * 2}px; height: ${HALF * 2}px; margin: -${HALF}px;
  display: none; pointer-events: none; user-select: none;
`;

/** Stands in for the landing ring at the edge of the window while the ring itself is outside the picture. */
export function createAimBadge(container: HTMLElement): AimBadge {
  const element = document.createElement('div');
  element.dataset['testid'] = 'aim';
  element.style.cssText = STYLE;
  element.innerHTML = SVG;
  const arrow = element.querySelector('path')!;
  container.append(element);

  const landing = new THREE.Vector3();
  const lens = { x: 1, y: 1 };
  const place: BadgePlace = { x: 0, y: 0, angle: 0, outside: 0 };
  const handover = createHandover();
  let free = -1;
  let visible = false;
  return {
    update(aim, camera, covered, dt) {
      free = free < 0 ? covered : free + (covered - free) * (1 - Math.exp(-RESPONSE * dt));
      let share = 0;
      if (!aim.visible) handover.reset();
      else {
        lens.y = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
        lens.x = lens.y * camera.aspect;
        landing.copy(aim.place).applyMatrix4(camera.matrixWorldInverse);
        placeBadge(landing, lens, window.innerWidth, window.innerHeight, free, place);
        share = handover.update(place.outside, dt);
      }
      const show = share > 0;
      if (show !== visible) element.style.display = show ? 'block' : 'none';
      visible = show;
      if (!show) return 0;
      const size = (0.6 + 0.4 * share) * (1 + (BRIGHT_SIZE - 1) * aim.brightness) * aim.pulse;
      element.style.opacity = String(share);
      element.style.color = aim.color.getStyle();
      element.style.transform = `translate(${place.x}px, ${place.y}px) scale(${size})`;
      arrow.setAttribute('transform', `rotate(${THREE.MathUtils.radToDeg(place.angle)})`);
      return share;
    },
  };
}
