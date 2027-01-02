import * as THREE from 'three';
import { isPost, type Furniture, type FurnitureKind } from '../../sim/furniture';
import { DISSOLVE } from '../dissolve';
import { createFurnitureModel, CROWN_BOTTOM, MODELS, type Detail } from './furniture-models';

export interface FurnitureView {
  readonly object: THREE.Object3D;
  /**
   * Chooses what this camera can see, in how much detail. Call it before every render, also before a second one in the
   * same frame. Foliage and posts dissolve where they hide the `bird`, and foliage where it hides a place in `marks`.
   * `dt` moves the wind.
   */
  update(camera: THREE.Camera, bird: Readonly<THREE.Vector3>, dt: number, marks?: readonly (Readonly<THREE.Vector3> | null)[]): void;
}

/** Between these distances from the camera the near version dissolves into the far one. */
export const SWITCH = [34, 42] as const;
/** Between these distances things dissolve that are only a few pixels large there. Trees stay. */
export const VANISH: Readonly<Record<FurnitureKind, readonly [number, number] | null>> = {
  tree: null,
  lamp: [110, 130],
  bench: [100, 115],
  bin: [85, 100],
};
/**
 * Things in the picture cast no shadow beyond this distance. The shadow of a tree ends with the shadowed area, the
 * others with about one pixel.
 */
const SHADOW_END: Readonly<Record<FurnitureKind, number>> = { tree: 160, lamp: 85, bench: 70, bin: 60 };
/** Things this close cast their shadow even when they are outside the picture, for the splat cam. */
const SHADOW_DISTANCE = 60;
/** Middle and radius of a sphere around a thing, and the radius with its shadow. In metres. */
const EXTENT: Readonly<Record<FurnitureKind, readonly [middle: number, radius: number, withShadow: number]>> = {
  tree: [3.4, 3.7, 6.5],
  lamp: [1.8, 1.9, 4],
  bench: [0.45, 1, 1.6],
  bin: [0.4, 0.55, 1.1],
};
/** Smallest and largest crown, as a share of the model. */
const CROWN_SIZE = [0.82, 1.08] as const;
/** How many places other than the bird foliage makes way for. */
const MARKS = 2;

/** What the shader needs to know about a vertex. */
const TRAITS = { solid: 0, post: 1, foliage: 2 } as const;
const VANISH_ORDER = ['tree', 'lamp', 'bench', 'bin'] as const;

/** How far towards the sun a surface looks for shadows, in metres: past the thing itself, for which the map is too coarse. */
const SHADOW_REACH = { solid: 0.6, foliage: 3.4 };

interface Model {
  position: ArrayLike<number>;
  normal: ArrayLike<number>;
  color: ArrayLike<number>;
  index: ArrayLike<number>;
  /** The first vertex of the foliage. */
  foliageFrom: number;
}

function createModel(kind: FurnitureKind, model: number, detail: Detail): Model {
  const { solid, foliage } = createFurnitureModel(kind, model, detail);
  const parts = [solid.build(), foliage.build()];
  const foliageFrom = solid.vertices;
  const join = (name: string) => parts.flatMap((part) => Array.from(part.getAttribute(name).array));
  return {
    position: join('position'),
    normal: join('normal'),
    color: join('color'),
    index: parts.flatMap((part, i) => Array.from(part.getIndex()!.array, (corner) => corner + i * foliageFrom)),
    foliageFrom,
  };
}

/** Where the triangles of every thing are in the list of all. */
interface Ranges {
  readonly start: Uint32Array;
  readonly count: Uint32Array;
}

/**
 * Trees, lamps, benches and bins of the whole city in one draw call and one for their shadows: one mesh holds them all
 * in both versions, and the index is filled for every picture with those that can be seen.
 */
export function createFurniture(furniture: readonly Furniture[]): FurnitureView {
  const models = new Map<string, Model>();
  const modelOf = (kind: FurnitureKind, variant: number, detail: Detail) => {
    const number = variant % MODELS[kind];
    const key = `${kind} ${number} ${detail}`;
    let model = models.get(key);
    if (!model) models.set(key, (model = createModel(kind, number, detail)));
    return model;
  };
  const chosen = { near: furniture.map(({ kind, variant }) => modelOf(kind, variant, 'near')), far: furniture.map(({ kind, variant }) => modelOf(kind, variant, 'far')) };
  const sum = (count: (model: Model) => number) => [...chosen.near, ...chosen.far].reduce((total, model) => total + count(model), 0);
  const vertices = sum(({ position }) => position.length / 3);
  const corners = sum(({ index }) => index.length);

  const positions = new Float32Array(vertices * 3);
  const normals = new Int8Array(vertices * 4);
  const colors = new Uint16Array(vertices * 4);
  const traits = new Uint8Array(vertices * 4);
  const all = new Uint32Array(corners);
  let vertex = 0;
  let corner = 0;
  const bake = (detail: Detail): Ranges => {
    const ranges = { start: new Uint32Array(furniture.length), count: new Uint32Array(furniture.length) };
    furniture.forEach(({ kind, box, yaw, variant }, i) => {
      const { position, normal, color, index, foliageFrom } = chosen[detail][i]!;
      ranges.start[i] = corner;
      ranges.count[i] = index.length;
      for (let k = 0; k < index.length; k++) all[corner++] = vertex + index[k]!;
      const share = ((variant >>> 6) % 256) / 255;
      const size = kind === 'tree' ? CROWN_SIZE[0] + (CROWN_SIZE[1] - CROWN_SIZE[0]) * share : 1;
      const turn = kind === 'tree' ? variant : 0;
      for (let v = 0; v < position.length / 3; v++, vertex++) {
        const isFoliage = v >= foliageFrom;
        const scale = isFoliage ? size : 1;
        const angle = yaw + (isFoliage ? turn : 0);
        const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
        const place = (x: number, z: number) => [sin * z - cos * x, -cos * z - sin * x] as const;
        const height = position[v * 3 + 1]!;
        const [x, z] = place(position[v * 3]! * scale, position[v * 3 + 2]! * scale);
        positions[vertex * 3] = box.x + x;
        positions[vertex * 3 + 1] = kind === 'tree' && isFoliage ? CROWN_BOTTOM + (height - CROWN_BOTTOM) * scale : height;
        positions[vertex * 3 + 2] = box.z + z;
        const [nx, nz] = place(normal[v * 4]!, normal[v * 4 + 2]!);
        normals[vertex * 4] = nx;
        normals[vertex * 4 + 1] = normal[v * 4 + 1]!;
        normals[vertex * 4 + 2] = nz;
        for (let c = 0; c < 4; c++) colors[vertex * 4 + c] = color[v * 4 + c]!;
        traits[vertex * 4] = isFoliage ? TRAITS.foliage : isPost(kind) ? TRAITS.post : TRAITS.solid;
        traits[vertex * 4 + 1] = detail === 'far' ? 1 : 0;
        traits[vertex * 4 + 2] = VANISH_ORDER.indexOf(kind);
        // The top of a crown moves more than its lower edge; flowers on a lamp hardly move.
        traits[vertex * 4 + 3] = isFoliage ? (kind === 'tree' ? 90 + Math.min(165, Math.max(0, height - CROWN_BOTTOM) * 50) : 40) : 0;
      }
    });
    return ranges;
  };
  const near = bake('near');
  const far = bake('far');

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 4, true));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4, true));
  geometry.setAttribute('traits', new THREE.BufferAttribute(traits, 4));
  const index = new THREE.BufferAttribute(new Uint32Array(corners), 1).setUsage(THREE.DynamicDrawUsage);
  geometry.setIndex(index);

  const uniforms = {
    bird: { value: new THREE.Vector3() },
    marks: { value: Array.from({ length: MARKS }, () => new THREE.Vector3()) },
    time: { value: 0 },
  };
  const object = new THREE.Mesh(geometry, createMaterial(uniforms));
  object.customDepthMaterial = createDepthMaterial(uniforms);
  object.castShadow = object.receiveShadow = true;
  // Chosen thing by thing instead.
  object.frustumCulled = false;

  const middles = furniture.map(({ kind, box }) => new THREE.Vector3(box.x, EXTENT[kind][0], box.z));
  const frustum = new THREE.Frustum();
  const view = new THREE.Matrix4();
  const sphere = new THREE.Sphere();
  const eye = new THREE.Vector3();
  /** The index holds first what is only drawn, then what is drawn with a shadow, then what is there only for its shadow. */
  let filled = 0;
  let shadowsFrom = 0;
  let inPicture = 0;
  const copy = ({ start, count }: Ranges, i: number) => {
    const end = start[i]! + count[i]!;
    for (let k = start[i]!; k < end; k++) index.array[filled++] = all[k]!;
  };
  object.onBeforeShadow = () => geometry.setDrawRange(shadowsFrom, filled - shadowsFrom);
  object.onAfterShadow = () => geometry.setDrawRange(0, inPicture);

  return {
    object,
    update(camera, bird, dt, marks) {
      // The waves repeat after this many seconds.
      uniforms.time.value = (uniforms.time.value + dt) % WIND_PERIOD;
      camera.updateMatrixWorld();
      eye.setFromMatrixPosition(camera.matrixWorld);
      uniforms.bird.value.copy(bird);
      for (let i = 0; i < MARKS; i++) uniforms.marks.value[i]!.copy(marks?.[i] ?? eye);
      frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      filled = 0;
      for (let pass = 0; pass < 3; pass++) {
        for (let i = 0; i < furniture.length; i++) {
          const { kind } = furniture[i]!;
          const vanish = VANISH[kind];
          sphere.center.copy(middles[i]!);
          const distance = sphere.center.distanceTo(eye);
          const radius = EXTENT[kind][1];
          if (vanish && distance - radius > vanish[1]) continue;
          // The cheap question first, because most things are in only one of the first two groups.
          if (pass < 2 && (distance > SHADOW_END[kind]) !== (pass === 0)) continue;
          sphere.radius = radius;
          if (frustum.intersectsSphere(sphere)) {
            if (pass === 2) continue;
            if (distance - radius < SWITCH[1]) copy(near, i);
            if (distance + radius > SWITCH[0]) copy(far, i);
          } else if (pass === 2) {
            sphere.radius = EXTENT[kind][2];
            // For a shadow alone the simple version is enough.
            if (distance < SHADOW_DISTANCE || (distance < SHADOW_END[kind] && frustum.intersectsSphere(sphere))) copy(far, i);
          }
        }
        if (pass === 0) shadowsFrom = filled;
        if (pass === 1) inPicture = filled;
      }
      geometry.setDrawRange(0, inPicture);
      index.clearUpdateRanges();
      index.addUpdateRange(0, filled);
      index.needsUpdate = true;
    },
  };
}

const WIND_PERIOD = 20 * Math.PI;

/** Every crown moves in its own time, as a slow wave that passes through the city. */
const SWAY = /* glsl */ `
  attribute vec4 traits; // solid, post or foliage; far version; kind; how much it moves
  uniform float time;

  vec3 sway(vec3 place) {
    float strength = traits.w / 255.0;
    float wave = time * 1.3 + place.x * 0.16 + place.z * 0.11;
    return place + strength * vec3(
      0.13 * sin(wave) + 0.03 * sin(time * 2.9 + place.y * 1.7 + place.x),
      0.025 * sin(time * 2.1 + place.x + place.z),
      0.1 * sin(wave + 1.1) + 0.03 * sin(time * 2.6 + place.y * 1.9 + place.z)
    );
  }
`;

const float = (value: number) => value.toFixed(3);

interface Uniforms {
  bird: { value: THREE.Vector3 };
  marks: { value: THREE.Vector3[] };
  time: { value: number };
}

function createMaterial(uniforms: Uniforms): THREE.Material {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 kind;\n${SWAY}`)
      .replace('#include <begin_vertex>', 'vec3 transformed = sway(position);\nkind = traits.xyz;')
      .replace(
        '#include <shadowmap_vertex>',
        `#include <shadowmap_vertex>
        #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
          mat4 toShadow = directionalShadowMatrix[0];
          vDirectionalShadowCoord[0] = toShadow * worldPosition;
          // The third row of the matrix says how much the depth changes along a metre of sunlight.
          vDirectionalShadowCoord[0].z -= (traits.x > 1.5 ? ${float(SHADOW_REACH.foliage)} : ${float(SHADOW_REACH.solid)})
            * length(vec3(toShadow[0][2], toShadow[1][2], toShadow[2][2]));
        #endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 kind;\nuniform vec3 bird;\nuniform vec3 marks[${MARKS}];\n${DISSOLVE}`)
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
        float away = length(vViewPosition);
        float dots = dissolvePattern();
        // One version appears in the pixels that the other leaves. A little overlap closes the gaps between their surfaces.
        if (kind.y < 0.5 ? dots < smoothstep(${float(SWITCH[0])}, ${float(SWITCH[1])}, away)
          : dots >= smoothstep(${float(SWITCH[0])}, ${float(SWITCH[1])}, away + 1.0)) discard;
        ${VANISH_ORDER.map((name, i) => {
          const vanish = VANISH[name];
          return vanish ? `if (abs(kind.z - ${float(i)}) < 0.5 && dots < smoothstep(${float(vanish[0])}, ${float(vanish[1])}, away)) discard;` : '';
        }).join('\n')}
        if (kind.x > 0.5) {
          float visible = visibleAroundBird(bird, vViewPosition);
          if (kind.x > 1.5) {
            // A camera inside a crown sees only the leaves further away.
            visible = min(visible, smoothstep(0.35, 1.1, away));
            for (int i = 0; i < ${MARKS}; i++) visible = min(visible, 0.1 + visibleAround(marks[i], 0.55, 0.95, vViewPosition));
          } else {
            visible = min(visible, smoothstep(0.15, 0.5, away));
          }
          if (visible <= dots) discard;
        }`,
      );
  };
  return material;
}

/** For the shadows, which move with the foliage and never dissolve. */
function createDepthMaterial(uniforms: Uniforms): THREE.Material {
  const material = new THREE.MeshDepthMaterial();
  material.onBeforeCompile = (shader) => {
    shader.uniforms['time'] = uniforms.time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${SWAY}`)
      .replace('#include <begin_vertex>', 'vec3 transformed = sway(position);');
  };
  return material;
}
