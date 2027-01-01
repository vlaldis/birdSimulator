import * as THREE from 'three';
import { HIT_RADIUS } from '../../sim/poop';
import type { Landing } from '../../sim/street-life';
import { layOnSurface } from './surface';

export interface Marker {
  readonly object: THREE.Object3D;
  update(landing: Landing | null, dt: number): void;
}

const FAINT = new THREE.Color(0xffffff);
const FAINT_OPACITY = 0.5;
const BRIGHT = new THREE.Color(0xffd60a);
const SEGMENTS = 40;
const LIFT = 0.03;
/** Half the width of the line: at least this many metres, and this share of the distance, so that it stays visible. */
const LINE = { metres: 0.035, perDistance: 0.0026 };
/** Times as wide when it would hit. */
const BRIGHT_LINE = 2;
const PULSES_PER_SECOND = 3;

/** A ring where a drop would land now, as large as the reach of a hit. */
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
  const object = new THREE.Mesh(geometry, material);
  object.frustumCulled = false;
  object.renderOrder = 20;
  object.visible = false;

  let time = 0;
  return {
    object,
    update(landing, dt) {
      object.visible = landing !== null;
      if (!landing) return;
      time = (time + dt) % 1;
      object.position.set(landing.x + landing.nx * LIFT, landing.y + landing.ny * LIFT, landing.z + landing.nz * LIFT);
      layOnSurface(landing, 0, object.quaternion);
      const pulse = landing.willHit ? 1 + 0.1 * Math.sin(time * PULSES_PER_SECOND * 2 * Math.PI) : 1;
      object.scale.setScalar(HIT_RADIUS * pulse);
      lineWidth.value = landing.willHit ? BRIGHT_LINE : 1;
      material.color.copy(landing.willHit ? BRIGHT : FAINT);
      material.opacity = landing.willHit ? 1 : FAINT_OPACITY;
    },
  };
}
