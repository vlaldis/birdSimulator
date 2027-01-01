import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Sunlight, sky and haze of a warm afternoon. */
export interface Environment {
  /** The sky and the clouds, for a view that has to do without them. */
  backdrop: readonly THREE.Object3D[];
  /** Keeps the shadows and the clouds around the bird. */
  update(x: number, z: number, yaw: number): void;
}

const TO_SUN = new THREE.Vector3(60, 100, 40).normalize();
const SUN_COLOR = 0xffdca6;
/** Light enough not to turn grey or lilac against the blue. */
const SUN_GLOW = 0xfff6dc;
const SKY_LIGHT = 0xdde6ff;
const GROUND_LIGHT = 0xd8b48c;

const ZENITH = 0x3f8fdc;
const MIDDLE = 0x8fcaf0;
/** Also the colour of the haze, so that the city melts into the sky. */
const HORIZON = 0xf1e2c8;
/** Leaves about 85 % of the colour at 100 m and 25 % at 300 m. */
const HAZE_DENSITY = 0.004;

const SHADOW_AREA = 200;
const SHADOW_MAP_SIZE = 4096;
const SHADOW_TEXEL = SHADOW_AREA / SHADOW_MAP_SIZE;
/** The shadowed area reaches further ahead of the bird than behind it. */
const SHADOW_AHEAD = 55;
const SUN_DISTANCE = 160;
const SHADOW_NEAR = 1;
const SHADOW_FAR = SUN_DISTANCE * 2;
/** Depth in metres by which a surface has to be behind another to lie in its shadow. */
const SHADOW_BIAS = 0.1;

/** How far towards the sun a small object looks for shadows, in metres. More than its own size. */
const SMALL_OBJECT_REACH = 0.6;
/** A define that marks the materials of small objects for the shader below. */
export const SMALL_OBJECT = 'SMALL_OBJECT';

/**
 * Where a surface looks up its shadow. Three.js moves every surface along its normal, which would hide the shadow of a
 * bird that stands on the ground. Here only walls move; flat ground and roofs cast no shadow on themselves and undo
 * most of `SHADOW_BIAS` instead.
 */
function patchShadowLookup(): void {
  const original = 'shadowWorldNormal * directionalLightShadows[ i ].shadowNormalBias';
  const chunk = THREE.ShaderChunk.shadowmap_vertex;
  if (chunk.includes(SMALL_OBJECT)) return;
  if (!chunk.includes(original)) throw new Error('The shadow shader of Three.js has changed');
  const toSun = `vec3(${TO_SUN.toArray().map((value) => value.toFixed(5)).join(', ')})`;
  THREE.ShaderChunk.shadowmap_vertex = chunk.replace(
    `vec4( ${original}, 0 )`,
    `vec4(
      #ifdef ${SMALL_OBJECT}
        ${toSun} * ${SMALL_OBJECT_REACH.toFixed(3)}
      #else
        shadowWorldNormal * vec3(1, 0, 1) * directionalLightShadows[ i ].shadowNormalBias
          - ${toSun} * max(shadowWorldNormal.y, 0.0) * ${(SHADOW_BIAS * 0.85).toFixed(3)}
      #endif
    , 0)`,
  );
}

/**
 * Lets an object of up to about half a metre cast shadows and lie in those of others, but not in its own: the shadow
 * map is too coarse for it.
 */
export function addSmallShadows(object: THREE.Object3D): void {
  object.traverse((part) => {
    if (!(part instanceof THREE.Mesh)) return;
    part.castShadow = part.receiveShadow = true;
    (part.material as THREE.Material).defines = { [SMALL_OBJECT]: '' };
  });
}

export function createEnvironment(scene: THREE.Scene, renderer: THREE.WebGLRenderer): Environment {
  patchShadowLookup();
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  scene.background = null;
  scene.fog = new THREE.FogExp2(HORIZON, HAZE_DENSITY);
  scene.add(new THREE.HemisphereLight(SKY_LIGHT, GROUND_LIGHT, 1.9));

  const sun = new THREE.DirectionalLight(SUN_COLOR, 3.2);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(SHADOW_MAP_SIZE);
  // Enough for walls that the sun only grazes.
  sun.shadow.normalBias = 0.1;
  sun.shadow.bias = -SHADOW_BIAS / (SHADOW_FAR - SHADOW_NEAR);
  const area = sun.shadow.camera;
  area.left = area.bottom = -SHADOW_AREA / 2;
  area.right = area.top = SHADOW_AREA / 2;
  area.near = SHADOW_NEAR;
  area.far = SHADOW_FAR;
  scene.add(sun, sun.target);

  const clouds = createClouds();
  const backdrop = [createSky(), clouds];
  scene.add(...backdrop);

  // The axes of the shadow map. Moving it by whole texels keeps the edges of the shadows still.
  const right = new THREE.Vector3(0, 1, 0).cross(TO_SUN).normalize();
  const up = new THREE.Vector3().crossVectors(TO_SUN, right);
  const centre = new THREE.Vector3();
  const snap = (axis: THREE.Vector3) => {
    const along = centre.dot(axis);
    centre.addScaledVector(axis, Math.round(along / SHADOW_TEXEL) * SHADOW_TEXEL - along);
  };

  return {
    backdrop,
    update(x, z, yaw) {
      centre.set(x + Math.sin(yaw) * SHADOW_AHEAD, 0, z - Math.cos(yaw) * SHADOW_AHEAD);
      snap(right);
      snap(up);
      sun.target.position.copy(centre);
      sun.position.copy(centre).addScaledVector(TO_SUN, SUN_DISTANCE);
      clouds.position.set(x, 0, z);
    },
  };
}

/** A gradient behind everything else, with the sun in it. */
function createSky(): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      zenith: { value: new THREE.Color(ZENITH) },
      middle: { value: new THREE.Color(MIDDLE) },
      horizon: { value: new THREE.Color(HORIZON) },
      sunColor: { value: new THREE.Color(SUN_GLOW) },
      toSun: { value: TO_SUN },
    },
    vertexShader: /* glsl */ `
      varying vec3 direction;
      void main() {
        direction = position;
        // Turns with the camera but never comes closer; the depth is the furthest possible.
        gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0)).xyww;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 zenith, middle, horizon, sunColor, toSun;
      varying vec3 direction;
      void main() {
        vec3 ray = normalize(direction);
        vec3 color = mix(horizon, middle, smoothstep(0.0, 0.3, ray.y));
        color = mix(color, zenith, smoothstep(0.15, 0.95, ray.y));
        float towards = max(dot(ray, toSun), 0.0);
        color = mix(color, sunColor, 0.55 * pow(towards, 40.0) * smoothstep(0.0, 0.3, ray.y));
        color = mix(color, vec3(1.0, 0.97, 0.86), smoothstep(0.9988, 0.9991, towards));
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
        // A trace of noise hides the bands of the gradient.
        gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
      }`,
  });
  const sky = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), material);
  sky.frustumCulled = false;
  // After everything solid, so that hidden sky costs nothing.
  sky.renderOrder = 10;
  return sky;
}

/** Puffs of each cloud: offset along, up and across, then radius, for a cloud about 3 units long. */
const PUFFS = [
  [0, 0.15, 0, 0.75],
  [-0.85, -0.05, 0.1, 0.5],
  [0.8, 0, -0.1, 0.6],
  [1.45, -0.12, 0.05, 0.36],
  [-1.4, -0.15, 0, 0.32],
  [0.25, 0, 0.45, 0.5],
] as const;
/** Compass direction in turns, distance, height and size in metres. Above the tallest roofs. */
const CLOUDS = [
  [0.03, 440, 170, 34],
  [0.13, 500, 235, 42],
  [0.22, 420, 150, 24],
  [0.34, 480, 200, 38],
  [0.45, 430, 165, 28],
  [0.56, 500, 225, 44],
  [0.67, 430, 155, 26],
  [0.78, 470, 215, 36],
  [0.9, 490, 160, 30],
  [0.96, 380, 250, 26],
] as const;

/** Faceted clouds in one mesh, with the light painted into their vertices. */
function createClouds(): THREE.Mesh {
  const parts = CLOUDS.flatMap(([turn, distance, height, size], cloud) =>
    PUFFS.slice(0, 4 + (cloud % 3)).map(([along, above, across, radius], puff) => {
      const part = new THREE.IcosahedronGeometry(radius, 1);
      part.rotateY(cloud + puff * 2);
      // Flat bottoms make them float instead of looking like balls.
      const positions = part.getAttribute('position');
      for (let i = 0; i < positions.count; i++) positions.setY(i, Math.max(positions.getY(i) * 0.8 + above, -0.25));
      part.translate(along * (cloud % 2 ? 1 : -1), 0, across);
      part.scale(size, size, size);
      part.translate(0, height, -distance);
      part.rotateY(-turn * Math.PI * 2);
      return part;
    }),
  );
  const geometry = mergeGeometries(parts);
  geometry.computeVertexNormals();

  const normals = geometry.getAttribute('normal');
  const colors = new Float32Array(normals.count * 3);
  const shade = new THREE.Color(0xb9cbe2);
  const light = new THREE.Color(0xfff8ea);
  const color = new THREE.Color();
  const normal = new THREE.Vector3();
  for (let i = 0; i < normals.count; i++) {
    normal.fromBufferAttribute(normals, i);
    const brightness = THREE.MathUtils.clamp(0.45 + 0.35 * normal.y + 0.35 * normal.dot(TO_SUN), 0, 1);
    color.lerpColors(shade, light, brightness).toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }));
}
