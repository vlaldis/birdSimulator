import * as THREE from 'three';
import { HIT_RADIUS } from '../../sim/poop';
import type { Landing } from '../../sim/street-life';
import { createGlide } from './glide';
import { layOnSurface } from './surface';

/** The ring as it is drawn now, for whatever else shows the same landing. */
export interface Aim {
  readonly visible: boolean;
  readonly place: Readonly<THREE.Vector3>;
  /** From 0, a miss, to 1, a hit. */
  readonly brightness: number;
  readonly color: THREE.Color;
  /** Current size as a share of the usual one. */
  readonly pulse: number;
}

export interface Marker {
  readonly aim: Aim;
  readonly object: THREE.Object3D;
  update(landing: Landing | null, dt: number): void;
  /** Call it after `update`. At 1 the ring cannot be seen, because something else shows the landing. */
  fade(share: number): void;
}

const FAINT = new THREE.Color(0xffffff);
const FAINT_OPACITY = 0.5;
/** The same, and how many times as wide the line is, on water with its white foam. */
const ON_WATER = { opacity: 0.9, line: 1.6 };
const BRIGHT = new THREE.Color(0xffd60a);
const SEGMENTS = 40;
const LIFT = 0.03;
/** Half the width of the line: at least this many metres, and this share of the distance, so that it stays visible. */
const LINE = { metres: 0.035, perDistance: 0.0026 };
/** Times as wide when it would hit. */
const BRIGHT_LINE = 2;
const PULSES_PER_SECOND = 3;
/** How quickly the colour changes, per second. */
const COLOR_RESPONSE = 20;
/** Opacity of the parts behind the bird, a person or a wall, as a share of the rest. */
const HIDDEN_SHARE = 0.6;

/** A ring where a drop would land now, as large as the reach of a hit. What covers it lets it shine through. */
export function createMarker(): Marker {
  const positions: number[] = [];
  const edges: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= SEGMENTS; i++) {
    const angle = (i / SEGMENTS) * 2 * Math.PI;
    for (const edge of [-1, 1]) {
      positions.push(Math.sin(angle), 0, Math.cos(angle));
      edges.push(edge);
    }
    if (i < SEGMENTS) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(index);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('edge', new THREE.Float32BufferAttribute(edges, 1));

  const lineWidth = { value: 1 };
  const material = new THREE.MeshBasicMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    side: THREE.DoubleSide,
    // Otherwise Three.js draws both sides of transparent things one after the other.
    forceSinglePass: true,
    polygonOffset: true,
    polygonOffsetFactor: -8,
    polygonOffsetUnits: -40,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms['lineWidth'] = lineWidth;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float edge;\nuniform float lineWidth;')
      .replace(
        '#include <begin_vertex>',
        `float away = length((modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz);
        float halfLine = lineWidth * max(${LINE.metres.toFixed(4)}, away * ${LINE.perDistance.toFixed(5)});
        vec3 transformed = position * (1.0 + edge * halfLine / ${HIT_RADIUS.toFixed(3)});`,
      );
  };
  const hiddenMaterial = material.clone();
  hiddenMaterial.onBeforeCompile = material.onBeforeCompile;
  hiddenMaterial.depthFunc = THREE.GreaterDepth;
  const object = new THREE.Mesh(geometry, material);
  const hidden = new THREE.Mesh(geometry, hiddenMaterial);
  object.add(hidden);
  object.frustumCulled = hidden.frustumCulled = false;
  object.renderOrder = hidden.renderOrder = 20;
  object.visible = false;

  const glide = createGlide();
  const place = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  const aim = { visible: false, place: glide.place, brightness: 0, color: material.color, pulse: 1 };
  let time = 0;
  let isLow = false;
  return {
    object,
    aim,
    update(landing, dt) {
      const appears = !object.visible;
      object.visible = aim.visible = landing !== null;
      if (!landing) {
        glide.reset();
        return;
      }
      time = (time + dt) % 1;
      // Only the river and its banks are below the street.
      isLow = landing.y < 0;
      place.set(landing.x + landing.nx * LIFT, landing.y + landing.ny * LIFT, landing.z + landing.nz * LIFT);
      glide.update(place, layOnSurface(landing, 0, turn), dt);
      object.position.copy(glide.place);
      object.quaternion.copy(glide.turn);
      const goal = landing.willHit ? 1 : 0;
      aim.brightness = appears ? goal : goal + (aim.brightness - goal) * Math.exp(-COLOR_RESPONSE * dt);
      aim.pulse = 1 + 0.1 * aim.brightness * Math.sin(time * PULSES_PER_SECOND * 2 * Math.PI);
      object.scale.setScalar(HIT_RADIUS * aim.pulse);
      const faintLine = isLow ? ON_WATER.line : 1;
      lineWidth.value = faintLine + (BRIGHT_LINE - faintLine) * aim.brightness;
      material.color.lerpColors(FAINT, BRIGHT, aim.brightness);
      hiddenMaterial.color.copy(material.color);
      this.fade(0);
    },
    fade(share) {
      const faint = isLow ? ON_WATER.opacity : FAINT_OPACITY;
      material.opacity = (faint + (1 - faint) * aim.brightness) * (1 - share);
      hiddenMaterial.opacity = material.opacity * HIDDEN_SHARE;
    },
  };
}
