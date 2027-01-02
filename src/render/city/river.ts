import * as THREE from 'three';
import type { Building } from '../../sim/city';
import { WATER_LEVEL, type River } from '../../sim/river';
import { MAX_RIPPLES, RIPPLE_LIFETIME } from '../../sim/ripples';
import type { Ripple } from '../../sim/street-life';
import { contains, edgesOf, sortedUnique, type Area } from './outline';

export interface RiverView {
  readonly object: THREE.Object3D;
  /**
   * Lets the water flow on and draws rings for the newest `ripples`. Call it once for every picture of the game, not
   * for every view in it. `alpha` is the share of a step since the last one.
   */
  update(ripples: readonly Ripple[], dt: number, alpha?: number): void;
}

const DEEP = 0x2389a6;
const SHALLOW = 0x53c2c4;
const FOAM = 0xf3fcf8;
/** Colour of the sky in flat reflections. */
const SKY = 0xa9d8ee;

/** Width of the foam along the shores, in metres. */
const SHORE = 0.9;
/** In metres per second where the river is as wide as a block, and slower where it is wider. */
const FLOW_SPEED = 0.9;
const CHANNEL_WIDTH = 16;
/** All movements repeat after this many seconds. */
const PERIOD = 20 * Math.PI;
const STEP = 1 / 60;
/** Size of the triangles that the surface seems to consist of, in metres. */
const FACET = 1.7;

/** What casts a shadow: banks, bridges and piers. The decks reach into the banks, which leaves no gap for the light. */
export const castersOf = ({ banks, bridges }: River): readonly Building[] => [
  ...banks,
  ...bridges.flatMap(({ along, deck, solids }) => [
    { ...deck, width: deck.width + (along === 'x' ? 1 : 0), depth: deck.depth + (along === 'z' ? 1 : 0) },
    ...solids,
  ]),
];

/** The surface between the banks in one draw call. It flows from the first water area to the last. */
export function createRiver({ water, bridges }: River): RiverView {
  const piers = bridges.flatMap(({ solids }) => solids.filter(({ base = 0 }) => base < WATER_LEVEL));
  const uniforms: Uniforms = {
    time: { value: 0 },
    ripples: { value: Array.from({ length: MAX_RIPPLES }, () => new THREE.Vector4()) },
    rippleCount: { value: 0 },
  };
  const object = new THREE.Mesh(createSurface(water, piers), createWaterMaterial(uniforms));
  object.receiveShadow = true;
  // After the buildings and the banks, which hide most of it.
  object.renderOrder = 5;
  return {
    object,
    update(ripples, dt, alpha = 1) {
      uniforms.time.value = (uniforms.time.value + dt) % PERIOD;
      const first = Math.max(0, ripples.length - MAX_RIPPLES);
      uniforms.rippleCount.value = ripples.length - first;
      for (let i = first; i < ripples.length; i++) {
        const { x, z, size, age } = ripples[i]!;
        uniforms.ripples.value[i - first]!.set(x, z, size, Math.max(0, age - (1 - alpha) * STEP));
      }
    },
  };
}

/** A grid of rectangles that has vertices along every shore and where the river bends. */
function createSurface(water: readonly Area[], piers: readonly Area[]): THREE.BufferGeometry {
  const isPierAt = (x: number, z: number) => piers.some((pier) => contains(pier, x, z));
  const isWet = (x: number, z: number) => water.some((area) => contains(area, x, z));
  const linesOf = (axis: 'x' | 'z') => {
    const size = axis === 'x' ? 'width' : 'depth';
    const grown = (by: number) => [...water, ...piers].map((area) => ({ ...area, [size]: area[size] + 2 * by }));
    const lines = [0, -SHORE, SHORE].flatMap((by) => edgesOf(grown(by), axis));
    // In whole millimetres, so that the same place never makes two lines.
    return sortedUnique(lines.map((line) => Math.round(line * 1000) / 1000));
  };
  const [xs, zs] = [linesOf('x'), linesOf('z')];

  const flows = water.map(({ z, width, depth }, i) => {
    const next = water[i + 1];
    const speed = (FLOW_SPEED * CHANNEL_WIDTH) / Math.max(CHANNEL_WIDTH, Math.min(width, depth));
    if (!next || width > depth) return [speed, 0] as const;
    return [0, next.z > z ? speed : -speed] as const;
  });

  const positions: number[] = [];
  const traits: number[] = [];
  const index: number[] = [];
  const vertices = new Map<string, number>();
  const vertexAt = (x: number, z: number) => {
    const key = `${x},${z}`;
    let vertex = vertices.get(key);
    if (vertex !== undefined) return vertex;
    vertices.set(key, (vertex = positions.length / 3));
    positions.push(x, WATER_LEVEL, z);
    const around = [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([sideX, sideZ]) => {
      const [nearX, nearZ] = [x + sideX! * 0.01, z + sideZ! * 0.01];
      return isWet(nearX, nearZ) && !isPierAt(nearX, nearZ);
    });
    const isShore = around.includes(false);
    // The mean of all areas that meet here, so that the flow turns gently in the bends.
    const near = water.flatMap((area, i) => (contains({ ...area, width: area.width + 0.01, depth: area.depth + 0.01 }, x, z) ? [flows[i]!] : []));
    const mean = (axis: 0 | 1) => near.reduce((sum, flow) => sum + flow[axis], 0) / Math.max(1, near.length);
    traits.push(mean(0), mean(1), isShore ? 1 : 0);
    return vertex;
  };
  for (let i = 1; i < xs.length; i++) {
    for (let j = 1; j < zs.length; j++) {
      const [x0, x1, z0, z1] = [xs[i - 1]!, xs[i]!, zs[j - 1]!, zs[j]!];
      const [x, z] = [(x0 + x1) / 2, (z0 + z1) / 2];
      if (!isWet(x, z) || isPierAt(x, z)) continue;
      const [a, b, c, d] = [vertexAt(x0, z1), vertexAt(x1, z1), vertexAt(x1, z0), vertexAt(x0, z0)];
      // The diagonal through a corner of the shore, so that the foam runs around it.
      const isShore = (vertex: number) => traits[vertex * 3 + 2]!;
      if (isShore(a) + isShore(c) === 1) index.push(a, b, c, a, c, d);
      else index.push(a, b, d, b, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(index);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(positions.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geometry.setAttribute('water', new THREE.Float32BufferAttribute(traits, 3));
  return geometry;
}

const color = (value: number) => {
  const { r, g, b } = new THREE.Color(value);
  return `vec3(${r.toFixed(4)}, ${g.toFixed(4)}, ${b.toFixed(4)})`;
};

interface Uniforms {
  time: { value: number };
  /** Place along x and z, size and age. */
  ripples: { value: THREE.Vector4[] };
  rippleCount: { value: number };
}

function createWaterMaterial(uniforms: Uniforms): THREE.Material {
  const material = new THREE.MeshLambertMaterial();
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 water;\nvarying vec3 flow;\nvarying vec2 place;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nflow = water;\nplace = position.xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        uniform float time;
        uniform vec4 ripples[${MAX_RIPPLES}];
        uniform int rippleCount;
        varying vec3 flow; // metres per second along x and z, and how close the shore is
        varying vec2 place;

        float random(vec2 cell) {
          // Without a sine, whose precision differs between graphics cards.
          vec3 p = fract(vec3(cell.xyx) * 0.1031);
          p += dot(p, p.yzx + 33.33);
          return fract((p.x + p.y) * p.z);
        }

        /** The triangle of a regular pattern around a point: a number for it, and the distance to its closest side. */
        vec3 facetAt(vec2 point) {
          vec2 skewed = vec2(point.x - point.y * 0.57735, point.y * 1.1547);
          vec2 cell = floor(skewed);
          vec2 inside = skewed - cell;
          float upper = step(1.0, inside.x + inside.y);
          vec2 corner = mix(inside, 1.0 - inside, upper);
          return vec3(cell + vec2(upper * 0.5, upper * 0.37), min(min(corner.x, corner.y), 1.0 - corner.x - corner.y));
        }

        /** Triangles of foam that grow, drift with the water and shrink again. */
        float foamAt(float phase, float seed, float blur) {
          float age = fract(time / ${(PERIOD / 8).toFixed(5)} + phase);
          vec3 facet = facetAt((place - flow.xy * (age - 0.5) * ${(PERIOD / 8).toFixed(5)}) / 0.62 + seed);
          float chance = random(facet.xy + seed);
          float size = 0.33 * sin(age * PI) * (0.55 + 0.45 * random(facet.yx + seed));
          return step(0.968, chance) * smoothstep(0.0, blur, facet.z - 0.3333 + size);
        }

        /** Two rings around every ripple that spread, get thinner and fade. */
        float ringsAt(float pixel) {
          float rings = 0.0;
          for (int i = 0; i < rippleCount; i++) {
            float away = distance(place, ripples[i].xy);
            float size = ripples[i].z;
            float age = ripples[i].w / ${RIPPLE_LIFETIME.toFixed(2)};
            // Quick at first. A drop makes rings of half the width of those of a bird.
            float reach = (0.35 + 0.65 * size) * (0.12 + 1.9 * (1.0 - (1.0 - age) * (1.0 - age)));
            float thick = (0.04 + 0.01 * size) * (1.0 - 0.5 * age);
            float outer = abs(away - reach) - thick;
            float inner = abs(away - reach * 0.55) - thick * 0.7;
            float soft = max(pixel, 0.01);
            float strength = (1.0 - age) * (0.55 + 0.45 * size) * 1.3;
            rings = max(rings, min(strength, 1.0) * (1.0 - smoothstep(0.0, soft, min(outer, inner))));
          }
          return rings;
        }`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        float pixel = max(length(dFdx(place)), length(dFdy(place)));
        // Patterns fade to their mean before they become smaller than the pixels.
        float crisp = 1.0 - smoothstep(0.25, 0.9, pixel);
        vec3 facet = facetAt(place / ${FACET.toFixed(2)});
        float own = random(facet.xy);
        float shimmer = sin(time * floor(6.0 + own * 8.0) / 10.0 + own * 40.0);
        float wide = sin(place.x * 0.11 + place.y * 0.05 + time * 0.2) * sin(place.y * 0.13 - place.x * 0.04 - time * 0.1);
        float light = 0.4 + 0.16 * wide + crisp * (0.17 * shimmer + 0.16 * (own - 0.5));
        diffuseColor.rgb = mix(${color(DEEP)}, ${color(SHALLOW)}, clamp(light + 0.3 * flow.z, 0.0, 1.0));
        vec3 toEye = normalize(vViewPosition);
        float grazing = 1.0 - clamp(dot(toEye, normalize(vNormal)), 0.0, 1.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, ${color(SKY)}, 0.6 * grazing * grazing * grazing);

        float blur = clamp(pixel * 2.0, 0.01, 0.3);
        float foam = max(foamAt(0.0, 3.7, blur), foamAt(0.5, 11.3, blur)) * crisp + 0.02 * (1.0 - crisp);
        float edge = 0.62 + 0.1 * sin(place.x * 1.9 + place.y * 1.3 + time * 1.1) + 0.1 * sin(place.x * 0.7 - place.y * 1.1 - time * 0.7);
        foam = max(foam, smoothstep(edge, edge + clamp(pixel * 1.5, 0.02, 0.5), flow.z));
        foam = max(foam, ringsAt(pixel));
        diffuseColor.rgb = mix(diffuseColor.rgb, ${color(FOAM)}, foam * 0.92);`,
      );
  };
  return material;
}
