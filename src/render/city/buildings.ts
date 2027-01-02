import * as THREE from 'three';
import type { Building } from '../../sim/city';
import type { BuildingDesign, RoofUnitKind } from '../../sim/city-design';
import { DISSOLVE } from '../dissolve';
import { CURTAIN, FOLIAGE_STEPS, MeshBuilder, shade, SIDES, TINT, type DetailRanges, type Paint, type Rect } from './mesh-builder';
import {
  BAY_WIDTH,
  CORNER_WIDTH,
  CORNICE_HEIGHT,
  createBay,
  createCorner,
  createCornice,
  createDoor,
  createGoods,
  createRoofUnit,
  createShop,
  createSignText,
  DISPLAY,
  GLASS,
  GLASS_TOP,
  GOODS,
  GOODS_COLORS,
  GOODS_PLACES,
  GOODS_WIDTH,
  PLAIN_ROOF_UNITS,
  GROUND_HEIGHT,
  grown,
  LEDGE,
  ROOF_UNIT_CORES,
  SIGN,
  STOREY_HEIGHT,
  SURROUND,
  TRIM,
  WHITE_STRIPES,
  WINDOWS,
  type Goods,
} from './parts';
import { addCoping, addPlainRoof, addRoof, addRoofMarks } from './roof';
import { noise, SHOP_COLORS, SHOPS, styleOf, type BuildingStyle } from './style';

/**
 * `simple` shows plain buildings at any distance and leaves out the shadow casters. It is for a second picture in the
 * same frame that reuses the shadows of the first, and has no effect on the next `full` update.
 */
export type CityDetail = 'full' | 'simple';

export interface CityBuildings {
  readonly object: THREE.Object3D;
  /**
   * Shows full detail around the camera and simple buildings further away. Foliage dissolves where it would hide the
   * bird from the camera.
   */
  update(camera: THREE.Vector3, bird?: THREE.Vector3, detail?: CityDetail): void;
}

/** Two blocks and the streets around them. */
const CHUNK_SIZE = 60;
/** Facades further away are drawn in a plainer version, even in a chunk that is near as a whole. */
export const NEAR_DISTANCE = 45;
/** Detail stays until the camera is this much further, so that it does not switch back and forth. */
const HYSTERESIS = 6;
/** Foliage has its full height within this distance and is flat where the far version takes over. */
const GROWN_DISTANCE = 26;
/** Edges of a few centimetres, thinner than a pixel from further away, are drawn within this distance. */
export const FINE_DISTANCE = 28;
/** The bars of windows, thinner than half a pixel from further away, are drawn within this distance. */
const BAR_DISTANCE = 150;
/** Width of these bars. */
const FAR_BAR = 0.08;
/** Shadows are cast by boxes hidden behind the deepest recess of the facades. */
export const CASTER_INSET = 0.36;
const WHITE = new THREE.Color(0xffffff);

type PartKind = 'bay0' | 'bay1' | 'shop0' | 'shop1' | 'corner' | Goods;
/** Parts of all walls of a chunk that lie in one plane. Hidden while the camera is behind it. */
interface Facade {
  readonly object: THREE.Object3D;
  readonly axis: 'x' | 'z';
  /** 1 when the walls face along the axis, -1 when against it. */
  readonly direction: 1 | -1;
  /** Position of the plane on the axis, times the direction. */
  readonly distance: number;
}
/** One version of a chunk. */
interface Level {
  readonly object: THREE.Object3D;
  /** Leaves out what the camera cannot see. `hasBars` is for the windows of the far version. */
  update(camera: THREE.Vector3, hasBars: boolean): void;
}
interface Placement {
  matrix: THREE.Matrix4;
  paint: Paint;
}

interface Bay {
  side: number;
  index: number;
  /** Places a part drawn 3.2 m wide with its lower left corner at the origin. */
  matrix: THREE.Matrix4;
}

function add<K, V>(lists: Map<K, V[]>, key: K, value: V): void {
  const list = lists.get(key);
  if (list) list.push(value);
  else lists.set(key, [value]);
}

/** Calls `visit` for every bay of one floor. */
function forEachBay({ building, baysPerSide }: BuildingDesign, y: number, scaleY: number, visit: (bay: Bay) => void): void {
  const { x, z, width, depth } = building;
  SIDES.forEach(({ angle }, side) => {
    const alongX = side % 2 === 0;
    const wall = alongX ? width : depth;
    const bayWidth = wall / baysPerSide;
    for (let index = 0; index < baysPerSide; index++) {
      const matrix = new THREE.Matrix4()
        .makeTranslation(x, y, z)
        .multiply(new THREE.Matrix4().makeRotationY(angle))
        .multiply(new THREE.Matrix4().makeTranslation(index * bayWidth - wall / 2, 0, (alongX ? depth : width) / 2))
        .scale(new THREE.Vector3(bayWidth / BAY_WIDTH, scaleY, 1));
      visit({ side, index, matrix });
    }
  });
}

const seedOf = ({ building, variant }: BuildingDesign) => variant + Math.round(building.x) * 31 + Math.round(building.z) * 17;

/** Some windows have curtains; the glass of the others varies slightly. */
function curtainAt(seed: number, floor: number, side: number, index: number): number {
  const chance = noise(seed, floor * 4 + side, index);
  return chance < 0.22 ? 0.75 : chance * 0.12;
}

/** Steps through names and colours from bay to bay, so that shops side by side differ. */
const shopAt = (seed: number, side: number, index: number) => ({
  kind: noise(seed, side, index + 50) < 0.5 ? (0 as const) : (1 as const),
  color: SHOP_COLORS[(Math.floor(noise(seed, side) * 100) + index * 3) % SHOP_COLORS.length]!,
  ...SHOPS[(Math.floor(noise(seed, side, 1) * 100) + index * 5) % SHOPS.length]!,
});

/** `casters` are solid boxes, drawn elsewhere, that cast a shadow together with the buildings. */
export function createBuildings(
  designs: readonly BuildingDesign[],
  nearDistance = NEAR_DISTANCE,
  casters: readonly Building[] = [],
): CityBuildings {
  const chunks = new Map<string, BuildingDesign[]>();
  for (const design of designs) {
    const key = `${Math.floor(design.building.x / CHUNK_SIZE)},${Math.floor(design.building.z / CHUNK_SIZE)}`;
    add(chunks, key, design);
  }

  const factory = createFactory();
  const object = new THREE.Group();
  const shadows = createShadowCasters(designs, casters);
  object.add(shadows);
  const levels = [...chunks.values()].map((chunk) => {
    const bounds = new THREE.Box3();
    for (const { building, roof } of chunk) {
      const { x, z, width, depth, height } = building;
      const top = Math.max(height, ...roof.map(({ box }) => box.height));
      bounds.expandByPoint(new THREE.Vector3(x - width / 2, 0, z - depth / 2));
      bounds.expandByPoint(new THREE.Vector3(x + width / 2, top, z + depth / 2));
    }
    const near = factory.createNear(chunk);
    const far = factory.createFar(chunk);
    near.object.visible = false;
    object.add(near.object, far.object);
    return { bounds, near, far, isNear: false, hasBars: false };
  });

  return {
    object,
    update(camera, bird = camera, detail = 'full') {
      const isFull = detail === 'full';
      shadows.visible = isFull;
      if (isFull) factory.birdPosition.copy(bird);
      for (const level of levels) {
        const { bounds, near, far } = level;
        if (isFull) {
          const distance = bounds.distanceToPoint(camera);
          level.isNear = distance < nearDistance + (level.isNear ? HYSTERESIS : 0);
          level.hasBars = distance < BAR_DISTANCE + (level.hasBars ? HYSTERESIS : 0);
        }
        near.object.visible = isFull && level.isNear;
        far.object.visible = !near.object.visible;
        (near.object.visible ? near : far).update(camera, level.hasBars);
      }
    },
  };
}

/** Holds the geometry and materials shared by all chunks. */
function createFactory() {
  const shapes: Record<PartKind, THREE.BufferGeometry> = {
    bay0: createBay(0).build(),
    bay1: createBay(1).build(),
    shop0: createShop(0).build(),
    shop1: createShop(1).build(),
    corner: createCorner().build(),
    ...(Object.fromEntries(GOODS.map((goods) => [goods, createGoods(goods).build()])) as Record<Goods, THREE.BufferGeometry>),
  };
  const door = createDoor();
  const units: Record<RoofUnitKind, MeshBuilder> = {
    chimney: createRoofUnit('chimney'),
    aircon: createRoofUnit('aircon'),
    vent: createRoofUnit('vent'),
  };
  const signs = new Map(SHOPS.map(({ name }) => [name, createSignText(name)]));
  const partMaterial = createPartMaterial();
  const birdPosition = new THREE.Vector3();
  const material = createFoliageMaterial(birdPosition);
  const farMaterial = createLayeredMaterial();

  /** One instanced mesh per kind of repeated part, and one mesh for everything else. */
  function createNear(chunk: readonly BuildingDesign[]): Level {
    const object = new THREE.Group();
    const facades = new Map<string, { facade: Facade; placements: Map<PartKind, Placement[]> }>();
    const place = (building: Building, side: number, kind: PartKind, placement: Placement) => {
      const { axis, direction } = SIDES[side]!;
      const distance = building[axis] * direction + (axis === 'z' ? building.depth : building.width) / 2;
      const key = `${side} ${distance}`;
      let wall = facades.get(key);
      if (!wall) {
        wall = { facade: { object: new THREE.Group(), axis, direction, distance }, placements: new Map() };
        facades.set(key, wall);
      }
      add(wall.placements, kind, placement);
    };
    /** Parts that belong to no single wall, or cost too little to be hidden with it. */
    const loose = new Map<PartKind, Placement[]>();
    const rest = new MeshBuilder();
    for (const design of chunk) {
      const style = styleOf(design);
      const seed = seedOf(design);
      const { building, groundHeight, storeys, storeyHeight } = design;

      forEachBay(design, 0, groundHeight / GROUND_HEIGHT, ({ side, index, matrix }) => {
        if (design.ground[side * design.baysPerSide + index] === 'door') {
          rest.add(door, matrix, { wall: style.ground, accent: style.accent, curtain: 0 });
          return;
        }
        const shop = shopAt(seed, side, index);
        const paint = { wall: style.ground, accent: shop.color, curtain: 0 };
        place(building, side, `shop${shop.kind}`, { matrix, paint });
        rest.add(signs.get(shop.name)!, matrix, paint);
        for (const [x, y, z] of GOODS_PLACES[shop.kind]!) {
          add(loose, shop.goods, { matrix: matrix.clone().multiply(new THREE.Matrix4().makeTranslation(x, y, z)), paint });
        }
      });
      for (let floor = 0; floor < storeys; floor++) {
        const y = groundHeight + floor * storeyHeight;
        forEachBay(design, y, storeyHeight / STOREY_HEIGHT, ({ side, index, matrix }) => {
          const paint = { wall: style.wall, accent: style.accent, curtain: curtainAt(seed, floor, side, index) };
          place(building, side, `bay${design.windowStyle}`, { matrix, paint });
        });
        if (style.corners) for (const corner of cornersOf(design, y, style)) add(loose, 'corner', corner);
      }
      addTop(rest, design, style);
      addCoping(rest, building);
      addRoof(rest, design, style.roof, seed);
      for (const { kind, box } of design.roof) {
        const turned = box.depth > box.width;
        const matrix = new THREE.Matrix4()
          .makeTranslation(box.x, building.height, box.z)
          .multiply(new THREE.Matrix4().makeRotationY(turned ? Math.PI / 2 : 0))
          .scale(
            new THREE.Vector3(
              Math.max(box.width, box.depth),
              box.height - building.height,
              Math.min(box.width, box.depth),
            ),
          );
        rest.add(units[kind], matrix, { wall: WHITE, accent: WHITE, curtain: 0 });
      }
    }

    const single = rest.buildSided();
    single.geometry.computeBoundingBox();
    const extent = single.geometry.boundingBox!;
    const mesh = new THREE.Mesh(single.geometry, material);
    mesh.receiveShadow = true;
    object.add(mesh);
    const instances: Instances[] = [];
    const addInstances = (parent: THREE.Object3D, placements: Map<PartKind, Placement[]>) => {
      for (const [kind, list] of placements) {
        const part = createInstances(shapes[kind], partMaterial, list);
        parent.add(part.object);
        instances.push(part);
      }
    };
    addInstances(object, loose);
    const walls = [...facades.values()].map(({ facade, placements }) => {
      addInstances(facade.object, placements);
      object.add(facade.object);
      return facade;
    });
    return {
      object,
      update(camera) {
        single.update(camera, extent.distanceToPoint(camera) < FINE_DISTANCE);
        for (const wall of walls) {
          wall.object.visible = camera[wall.axis] * wall.direction > wall.distance - LEDGE;
        }
        for (const { object: part, bounds, ranges } of instances) {
          const distance = bounds.distanceToPoint(camera);
          const range = distance < FINE_DISTANCE ? ranges.full : distance < NEAR_DISTANCE ? ranges.coarse : ranges.plain;
          part.geometry.setDrawRange(range[0], range[1]);
        }
      },
    };
  }

  /** Flat pictures of the same facades, with the layers that lie in one plane ordered by `lift`. */
  function createFar(chunk: readonly BuildingDesign[]): Level {
    const mesh = new MeshBuilder();
    const lifts: number[] = [];
    const paint: Paint = { wall: WHITE, accent: WHITE, curtain: 0 };
    const addFlat = (rect: Rect, color: THREE.Color, matrix: THREE.Matrix4, lift: number, top = color, as?: 'asFine' | 'asPlain') => {
      const flat = new MeshBuilder();
      const draw = () => flat.panel(rect, 0, color, TINT.none, top);
      if (as) flat[as](draw);
      else draw();
      mesh.add(flat, matrix, paint);
      lifts.push(lift, lift, lift, lift);
    };
    for (const design of chunk) {
      const style = styleOf(design);
      const seed = seedOf(design);
      const { building, groundHeight, storeys, storeyHeight } = design;
      /** All bays of a wall, measured in the frame of the first one. */
      const wallWidth = BAY_WIDTH * design.baysPerSide;

      forEachBay(design, 0, 1, ({ side, index, matrix }) => {
        if (index === 0) addFlat([0, 0, wallWidth, groundHeight], style.ground, matrix, 0);
        const stretched = matrix.clone().scale(new THREE.Vector3(1, groundHeight / GROUND_HEIGHT, 1));
        if (design.ground[side * design.baysPerSide + index] === 'door') {
          addFlat([0.75, 0, 2.45, 3.3], TRIM, stretched, 1);
          addFlat([0.95, 0, 2.25, 2.4], style.accent, stretched, 2);
          return;
        }
        const shop = shopAt(seed, side, index);
        addFlat([0.2, 0, 3, 3.6], shop.color, stretched, 1);
        addFlat(shop.kind === 0 ? [0.29, 0.64, 1.91, 2.83] : [0.29, 0.54, 2.91, 2.4], shade(DISPLAY, 0.6), stretched, 2);
        if (shop.kind === 0) addFlat([2.13, 0.5, 2.87, 2.8], GLASS, stretched, 2, GLASS_TOP);
        else for (const stripe of WHITE_STRIPES) addFlat(stripe, TRIM, stretched, 2);
        for (const [x, y] of GOODS_PLACES[shop.kind]!) {
          addFlat([x, y, x + GOODS_WIDTH, y + 0.18], GOODS_COLORS[shop.goods], stretched, 3);
        }
        const half = shop.name.length * 0.125;
        addFlat([1.6 - half, SIGN[1] + 0.12, 1.6 + half, SIGN[3] - 0.12], shop.color.clone().lerp(TRIM, 0.5), stretched, 2);
      });

      const { opening, panes, accents } = WINDOWS[design.windowStyle]!;
      const upper = building.height - groundHeight;
      forEachBay(design, groundHeight, 1, ({ side, index, matrix }) => {
        if (index === 0) {
          addFlat([0, 0, wallWidth, upper], style.wall, matrix, 0);
          addFlat([0, upper - CORNICE_HEIGHT, wallWidth, upper], shade(TRIM, 0.95), matrix, 1);
        }
        for (let floor = 0; floor < storeys; floor++) {
          const storey = matrix
            .clone()
            .multiply(new THREE.Matrix4().makeTranslation(0, floor * storeyHeight, 0))
            .scale(new THREE.Vector3(1, storeyHeight / STOREY_HEIGHT, 1));
          if (index === 0) addFlat([0, 0, wallWidth, 0.12], TRIM, storey, 1);
          // Shutters overlap the stone around the window.
          for (const rect of accents) addFlat(rect, shade(style.accent, 0.88), storey, 2);
          addFlat(grown(opening, SURROUND), TRIM, storey, 1);
          const curtain = curtainAt(seed, floor, side, index);
          // The bars of the window lighten its colour a little.
          const glass = (color: THREE.Color) => color.clone().lerp(CURTAIN, curtain).lerp(TRIM, 0.05);
          const pane = grown(opening, -0.08);
          addFlat(pane, glass(GLASS), storey, 2, glass(GLASS_TOP), 'asFine');
          // Without bars the glass is lighter by the share that they cover, so that the window keeps its brightness.
          const covered = ((panes - 1) * FAR_BAR) / (pane[2] - pane[0]);
          const mixed = (color: THREE.Color) => glass(color).lerp(TRIM, covered);
          addFlat(pane, mixed(GLASS), storey, 4, mixed(GLASS_TOP), 'asPlain');
          const paneWidth = (opening[2] - opening[0]) / panes;
          for (let bar = 1; bar < panes; bar++) {
            const middle = opening[0] + bar * paneWidth;
            addFlat([middle - FAR_BAR / 2, opening[1] + 0.08, middle + FAR_BAR / 2, opening[3] - 0.08], TRIM, storey, 3, TRIM, 'asFine');
          }
          if (!style.corners) continue;
          if (index === 0) addFlat([0, 0, CORNER_WIDTH, STOREY_HEIGHT], TRIM, storey, 2);
          if (index === design.baysPerSide - 1) {
            addFlat([BAY_WIDTH - CORNER_WIDTH, 0, BAY_WIDTH, STOREY_HEIGHT], TRIM, storey, 2);
          }
        }
      });

      addCoping(mesh, building);
      addPlainRoof(mesh, building, style.roof);
      while (lifts.length < mesh.vertices) lifts.push(0);
      addRoofMarks(mesh, design, style.roof, seed);
      // The units are lifted like the marks, which would show through them in the distance otherwise.
      for (const { kind, box } of design.roof) {
        const { body, cap, capFrom, capTo } = PLAIN_ROOF_UNITS[kind];
        const rise = box.height - building.height;
        const addBox = (color: THREE.Color, from: number, to: number, isOpen: boolean) =>
          mesh.box(
            [box.x - box.width / 2, building.height + from * rise, box.z - box.depth / 2],
            [box.x + box.width / 2, building.height + to * rise, box.z + box.depth / 2],
            color,
            TINT.none,
            isOpen,
          );
        addBox(body, 0, capFrom, true);
        addBox(cap, capFrom, capTo, false);
      }
      while (lifts.length < mesh.vertices) lifts.push(1);
    }
    const sided = mesh.buildSided();
    sided.geometry.setAttribute('lift', new THREE.BufferAttribute(new Uint8Array(lifts), 1));
    const object = new THREE.Mesh(sided.geometry, farMaterial);
    object.receiveShadow = true;
    return { object, update: sided.update };
  }

  return { createNear, createFar, birdPosition };
}

function cornersOf({ building, storeyHeight }: BuildingDesign, y: number, style: BuildingStyle): Placement[] {
  const { x, z, width, depth } = building;
  const corners = [
    [1, 1, 0],
    [1, -1, Math.PI / 2],
    [-1, -1, Math.PI],
    [-1, 1, -Math.PI / 2],
  ] as const;
  return corners.map(([sideX, sideZ, angle]) => ({
    matrix: new THREE.Matrix4()
      .makeTranslation(x + (sideX * width) / 2, y, z + (sideZ * depth) / 2)
      .multiply(new THREE.Matrix4().makeRotationY(angle))
      .scale(new THREE.Vector3(1, storeyHeight / STOREY_HEIGHT, 1)),
    paint: { wall: style.wall, accent: style.accent, curtain: 0 },
  }));
}

/** The plain band under the roof and the cornice around it. */
function addTop(mesh: MeshBuilder, design: BuildingDesign, style: BuildingStyle): void {
  const { x, z, width, depth, height } = design.building;
  const bandBottom = design.groundHeight + design.storeys * design.storeyHeight;
  SIDES.forEach(({ angle }, side) => {
    const alongX = side % 2 === 0;
    const wall = alongX ? width : depth;
    const matrix = new THREE.Matrix4()
      .makeTranslation(x, height, z)
      .multiply(new THREE.Matrix4().makeRotationY(angle))
      .multiply(new THREE.Matrix4().makeTranslation(0, 0, (alongX ? depth : width) / 2));
    // Two of the mouldings reach around the corners, the other two fit between them.
    const part = createCornice(wall, alongX ? LEDGE : 0);
    part.panel([-wall / 2, bandBottom - height, wall / 2, 0], 0, style.wall);
    mesh.add(part, matrix, { wall: WHITE, accent: WHITE, curtain: 0 });
  });
}

interface Instances {
  readonly object: THREE.InstancedMesh;
  readonly bounds: THREE.Box3;
  readonly ranges: DetailRanges;
}

function createInstances(
  shape: THREE.BufferGeometry,
  material: THREE.Material,
  placements: readonly Placement[],
): Instances {
  // Shares the vertices with the other chunks and adds its own colours.
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(shape.index);
  for (const [name, attribute] of Object.entries(shape.attributes)) geometry.setAttribute(name, attribute);
  const walls = new Float32Array(placements.length * 3);
  const accents = new Float32Array(placements.length * 4);
  const mesh = new THREE.InstancedMesh(geometry, material, placements.length);
  const bounds = new THREE.Box3();
  const box = new THREE.Box3();
  shape.computeBoundingBox();
  placements.forEach(({ matrix, paint }, i) => {
    bounds.union(box.copy(shape.boundingBox!).applyMatrix4(matrix));
    mesh.setMatrixAt(i, matrix);
    paint.wall.toArray(walls, i * 3);
    paint.accent.toArray(accents, i * 4);
    accents[i * 4 + 3] = paint.curtain;
  });
  geometry.setAttribute('wallColor', new THREE.InstancedBufferAttribute(walls, 3));
  geometry.setAttribute('accentColor', new THREE.InstancedBufferAttribute(accents, 4));
  mesh.boundingSphere = bounds.getBoundingSphere(new THREE.Sphere());
  mesh.receiveShadow = true;
  return { object: mesh, bounds, ranges: shape.userData['ranges'] as DetailRanges };
}

/** Colours the vertices of instanced parts by their tint, like `MeshBuilder.add` does for single parts. */
function createPartMaterial(): THREE.Material {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.uniforms['curtain'] = { value: CURTAIN };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float tint;
        attribute vec3 wallColor;
        attribute vec4 accentColor;
        uniform vec3 curtain;`,
      )
      .replace(
        '#include <color_vertex>',
        `#include <color_vertex>
        if (tint > 2.5) vColor.rgb = mix(vColor.rgb, curtain, accentColor.a);
        else if (tint > 1.5) vColor.rgb *= accentColor.rgb;
        else if (tint > 0.5) vColor.rgb *= wallColor;`,
      );
  };
  return material;
}

/**
 * For parts with foliage. It sinks to the flat marks of the far version with the distance, so that it does not pop up
 * when a chunk changes its detail, and dissolves in front of the bird.
 */
function createFoliageMaterial(bird: THREE.Vector3): THREE.Material {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.uniforms['bird'] = { value: bird };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float foliage;\nvarying float isFoliage;')
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        isFoliage = min(foliage, 1.0);
        float flatness = isFoliage * smoothstep(${GROWN_DISTANCE.toFixed(1)}, ${NEAR_DISTANCE.toFixed(1)}, distance(position, cameraPosition));
        objectNormal = normalize(mix(objectNormal, vec3(0.0, 1.0, 0.0), flatness));`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        transformed.y -= max(foliage - 1.0, 0.0) / ${FOLIAGE_STEPS.toFixed(1)} * 0.92 * flatness;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform vec3 bird;\nvarying float isFoliage;\n${DISSOLVE}`)
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
        if (isFoliage > 0.5 && isDissolved(visibleAroundBird(bird, vViewPosition))) discard;`,
      );
  };
  return material;
}

/** Draws faces with a higher `lift` over others in the same plane, as `polygonOffset` would, within one mesh. */
function createLayeredMaterial(): THREE.Material {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float lift;')
      .replace('#include <project_vertex>', '#include <project_vertex>\ngl_Position.z -= lift * 2e-6 * gl_Position.w;');
  };
  return material;
}

/** How far the shadow of another box stays inside it, or a quarter of a thin one. More than the recesses in its faces. */
const OTHER_INSET = 0.15;

/**
 * Plain boxes just inside the walls and roof units, for the whole city, and inside the `others`. They also close
 * hairline gaps in facades.
 */
function createShadowCasters(designs: readonly BuildingDesign[], others: readonly Building[]): THREE.Object3D {
  const ofBuildings = designs.flatMap(({ building, roof }) => [
    {
      ...building,
      width: building.width - 2 * CASTER_INSET,
      depth: building.depth - 2 * CASTER_INSET,
      height: building.height - CASTER_INSET,
      bottom: 0,
    },
    ...roof.map(({ kind, box }) => {
      const [side, top] = ROOF_UNIT_CORES[kind];
      return {
        ...box,
        width: box.width * side,
        depth: box.depth * side,
        height: building.height + (box.height - building.height) * top,
        bottom: building.height - 1,
      };
    }),
  ]);
  const ofOthers = others.map(({ x, z, width, depth, height, base = 0 }) => {
    const inset = (size: number) => Math.min(OTHER_INSET, size / 4);
    return {
      x,
      z,
      width: width - 2 * inset(width),
      depth: depth - 2 * inset(depth),
      height: height - inset(height - base),
      bottom: base + inset(height - base),
    };
  });
  const boxes = [...ofBuildings, ...ofOthers];
  // Back faces, the default, would leave a line of light along the shaded walls.
  const material = new THREE.MeshLambertMaterial({ color: 0x8a7664, shadowSide: THREE.FrontSide });
  const box = new MeshBuilder();
  box.box([-0.5, -0.5, -0.5], [0.5, 0.5, 0.5], WHITE);
  const mesh = new THREE.InstancedMesh(box.build(), material, boxes.length);
  const matrix = new THREE.Matrix4();
  boxes.forEach(({ x, z, width, depth, height, bottom }, i) => {
    matrix.makeScale(width, height - bottom, depth);
    mesh.setMatrixAt(i, matrix.setPosition(x, (height + bottom) / 2, z));
  });
  mesh.castShadow = true;
  return mesh;
}
