import * as THREE from 'three';
import { createTargetMarker } from '../../src/render/attack/target-marker';
import { createContactSpot } from '../../src/render/bird/contact-spot';
import { createLooseFeathers } from '../../src/render/bird/feathers';
import { createBird } from '../../src/render/bird/model';
import { NANDAY } from '../../src/render/bird/species';
import { createBuildings, NEAR_DISTANCE } from '../../src/render/city/buildings';
import { addSmallShadows, createEnvironment } from '../../src/render/city/environment';
import { createFurniture } from '../../src/render/city/furniture';
import { createGround } from '../../src/render/city/ground';
import { castersOf, createRiver } from '../../src/render/city/river';
import { styleOf } from '../../src/render/city/style';
import { createPeopleView } from '../../src/render/people/people';
import { createPoopView } from '../../src/render/poop/poop';
import { createSplatCam } from '../../src/render/poop/splat-cam';
import { CITY } from '../../src/sim/city';
import { CITY_DESIGN } from '../../src/sim/city-design';
import { START, type BirdState } from '../../src/sim/flight';
import type { Landing, StreetLife } from '../../src/sim/street-life';
import { createAttack } from '../../src/sim/attack';
import { MAX_DROPS, MAX_SPLATS } from '../../src/sim/poop';
import { createScore } from '../../src/sim/score';
import { MAX_RIPPLES } from '../../src/sim/ripples';
import { RIVER, WATER_LEVEL } from '../../src/sim/river';
import { FURNITURE, SOLIDS } from '../../src/sim/solids';
import { createStreetLife } from '../../src/sim/world';
import type { Preview } from './preview';

type Point = [x: number, y: number, z: number];

interface Shot {
  label: string;
  camera: Point;
  target: Point;
  /** Draws every building in the same detail, whatever its distance. */
  detail?: 'near' | 'far';
  /** Hits the person nearest to the target and opens the splat cam. */
  hit?: boolean;
}

const COLUMNS = 2;
const CELL = { width: 1280, height: 720 };
const MAX_DRAW_CALLS = 200;
const MAX_TRIANGLES = 500_000;

const CASTERS = castersOf(RIVER);

/** The roof garden nearest to the middle of the city. */
const garden = CITY_DESIGN.filter((design) => styleOf(design).roof === 'garden').reduce((a, b) =>
  Math.hypot(a.building.x, a.building.z) < Math.hypot(b.building.x, b.building.z) ? a : b,
).building;

/** Half a chunk further than the switch, so that the nearest chunk is just about to change. */
const SWITCH: Pick<Shot, 'camera' | 'target'> = { camera: [0, 24, NEAR_DISTANCE + 62], target: [8, 12, 40] };

/** Streets cross at the origin; the nearest walls stand at 7 m. */
const shots: Shot[] = [
  { label: 'Beside a wall at 2 m', camera: [5, 6.7, 24], target: [7.5, 5.8, 19] },
  { label: 'Shutters at 1.2 m', camera: [-5.6, 6.6, 20.5], target: [-7, 6.2, 18.8] },
  { label: 'Shop from walking height', camera: [2, 0.8, 21], target: [7, 1.6, 15] },
  { label: 'Pavement', camera: [-4.6, 0.8, 24], target: [-6.4, 1.3, 14] },
  { label: 'Street at 5 m', camera: [0, 5, 27], target: [0, 4, 0] },
  { label: 'Street at 20 m', camera: [0, 20, 60], target: [0, 16, 30] },
  { label: 'Roofs', camera: [-3, 36, 32], target: [15, 26, 5] },
  {
    label: 'Walking on a roof',
    camera: [garden.x + 4, garden.height + 0.8, garden.z + 6],
    target: [garden.x - 1, garden.height, garden.z - 3],
  },
  { label: 'Crossing', camera: [-5, 14, 16], target: [1, 0, 0] },
  { label: 'City edge', camera: [150, 22, 245], target: [190, 8, 205] },
  { label: 'At the switch, near version', ...SWITCH, detail: 'near' },
  { label: 'At the switch, far version', ...SWITCH, detail: 'far' },
  { label: 'Skyline from 60 m', camera: [40, 60, 190], target: [0, 40, 60] },
  { label: 'Towards the sun', camera: [-40, 45, -60], target: [0, 85, -33] },
  { label: 'Front door', camera: [5.2, 1.5, 24.5], target: [7, 1.7, 20.5] },
  { label: 'River from the start', camera: [0, 9, 42], target: [0, 2, 0] },
  { label: 'River, flying low', camera: [34, -1.6, -15], target: [0, -1.9, -15] },
  { label: 'Splash and rings', camera: [32, -1, -14], target: [22, -3.5, -15] },
  { label: 'Under the stone bridge', camera: [9, -2.2, -15], target: [-20, -1.6, -15] },
  { label: 'Inner corner', camera: [-88, 7, -36], target: [-104, -2, -18] },
  { label: 'River from above', camera: [-20, 45, 25], target: [-20, 0, -14] },
  { label: 'Tunnel', camera: [-105, -0.5, -88], target: [-105, -2, -113] },
  { label: 'Concrete bridge, x = 60', camera: [72, 1.5, -12], target: [60, -0.5, -17] },
  { label: 'Steel bridge, z = 30', camera: [107, -0.8, 47], target: [104, -0.3, 30] },
  { label: 'Harbour bridge, z = 90', camera: [102, 0.5, 74], target: [106, -0.6, 90] },
  { label: 'Harbour mouth, x = 210', camera: [180, 4, 128], target: [210, -1, 118] },
  { label: 'Bay', camera: [190, 24, 90], target: [290, 0, 160] },
  { label: 'Harbour from above', camera: [100, 50, 190], target: [165, 0, 112] },
  { label: 'People around a crossing', camera: [-2, 5, 14], target: [0, 1, 4] },
  { label: 'Splat cam open over water', camera: [34, 7, -26], target: [21, 0, -25], hit: true },
  { label: 'Splat cam open', camera: [0, 20, 60], target: [0, 14, 48], hit: true },
];

function drawSheet(): Preview {
  const sheet = document.createElement('canvas');
  sheet.width = COLUMNS * CELL.width;
  sheet.height = Math.ceil(shots.length / COLUMNS) * CELL.height;
  const context = sheet.getContext('2d')!;
  context.font = '24px sans-serif';

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(CELL.width, CELL.height);
  const scene = new THREE.Scene();
  const environment = createEnvironment(scene, renderer);
  const buildings = createBuildings(CITY_DESIGN, NEAR_DISTANCE, CASTERS);
  const detailed = { near: createBuildings(CITY_DESIGN, Infinity, CASTERS), far: createBuildings(CITY_DESIGN, 0, CASTERS) };
  const river = createRiver(RIVER);
  scene.add(createGround(CITY, RIVER), river.object);
  /** Everything that moves, always with the bird in the picture. */
  const street = showStreetLife(scene, environment.backdrop);
  river.update(street.ripples, 7);

  // The lens of the game camera.
  const camera = new THREE.PerspectiveCamera(65, CELL.width / CELL.height, 0.03, 600);
  const report: string[] = [];
  const problems: string[] = [];
  const measure = (label: string) => {
    // Three.js counts the shadow pass too.
    const { calls, triangles } = renderer.info.render;
    return { calls, triangles, line: `${label}: ${calls} draw calls, ${triangles} triangles` };
  };

  shots.forEach((shot, i) => {
    camera.position.set(...shot.camera);
    camera.lookAt(...shot.target);
    const yaw = Math.atan2(shot.target[0] - shot.camera[0], shot.camera[2] - shot.target[2]);
    const shown = shot.detail ? detailed[shot.detail] : buildings;
    scene.add(shown.object);
    shown.update(camera.position);
    environment.update(shot.camera[0], shot.camera[2], yaw);
    street.update(camera);
    renderer.render(scene, camera);
    const { calls, triangles, line } = measure(shot.label);
    if (shot.hit) street.hit(shot.target[0], shot.target[2], yaw, renderer, shown);
    scene.remove(shown.object);

    report.push(line);
    if (!shot.detail && (calls > MAX_DRAW_CALLS || triangles > MAX_TRIANGLES)) problems.push(`Over budget - ${line}`);

    const x = (i % COLUMNS) * CELL.width;
    const y = Math.floor(i / COLUMNS) * CELL.height;
    context.drawImage(renderer.domElement, x, y);
    context.fillStyle = '#ffffffb0';
    context.fillRect(x, y, context.measureText(line).width + 28, 44);
    context.fillStyle = '#10202c';
    context.fillText(line, x + 14, y + 31);
  });

  // The most expensive views anywhere in the city, looking slightly down, with the splat cam
  // open. Only counted, not drawn: thousands of
  // full frames at once are too much for the graphics card.
  const gl = renderer.getContext();
  gl.drawElements = gl.drawArrays = () => {};
  (gl as WebGL2RenderingContext).drawElementsInstanced = () => {};
  scene.add(buildings.object);
  street.showBird();
  const worst = { calls: { calls: 0, triangles: 0, line: '' }, triangles: { calls: 0, triangles: 0, line: '' } };
  const forward = new THREE.Vector3();
  let mostInPanel = 0;
  const places: Point[] = [];
  for (let x = -180; x <= 180; x += 30) {
    for (let z = -180; z <= 180; z += 30) for (const height of [2, 20, 45]) places.push([x, height, z]);
  }
  // Low over the water, also below the quays.
  for (const { x, z } of RIVER.cells) for (const height of [-2, 2]) places.push([x, height, z]);
  for (const [x, height, z] of places) {
    // Arriving from all sides leaves as much in full detail as possible.
    for (const [dx, dz] of [[10, 0], [-10, 0], [0, 10], [0, -10], [0, 0]] as const) {
      buildings.update(camera.position.set(x + dx, height, z + dz));
    }
    for (let turn = 0; turn < 8; turn++) {
      const yaw = (turn * Math.PI) / 4;
      forward.set(Math.sin(yaw), -0.25, -Math.cos(yaw)).add(camera.position);
      camera.lookAt(forward);
      environment.update(x, z, yaw);
      street.update(camera);
      renderer.render(scene, camera);
      const main = measure('');
      street.hit(x, z, yaw, renderer, buildings);
      const panel = measure('');
      buildings.update(camera.position);
      mostInPanel = Math.max(mostInPanel, panel.calls);
      const calls = main.calls + panel.calls;
      const triangles = main.triangles + panel.triangles;
      const line = `from (${x}, ${height}, ${z}) at ${turn * 45} degrees: ${calls} draw calls, ${triangles} triangles`;
      const measured = { calls, triangles, line: `${line}, of which the splat cam ${panel.calls} and ${panel.triangles}` };
      if (measured.calls > worst.calls.calls) worst.calls = measured;
      if (measured.triangles > worst.triangles.triangles) worst.triangles = measured;
    }
  }
  report.push(`Most draw calls in the splat cam: ${mostInPanel}`, `Most draw calls ${worst.calls.line}`, `Most triangles ${worst.triangles.line}`);
  if (worst.calls.calls > MAX_DRAW_CALLS) problems.push(`Over budget - ${worst.calls.line}`);
  if (worst.triangles.triangles > MAX_TRIANGLES) problems.push(`Over budget - ${worst.triangles.line}`);
  return { picture: sheet.toDataURL('image/png'), report, problems };
}

/** As much as can be there at once: people, drops, bursts, splats, the landing ring and the bird. */
function showStreetLife(scene: THREE.Scene, backdrop: readonly THREE.Object3D[]) {
  const life: StreetLife = {
    ...createStreetLife(1),
    drops: Array.from({ length: MAX_DROPS }, (_, id) => ({ id, x: 1, y: 12 + id, z: 45 + id, vx: 0, vy: -9, vz: -14, fallen: 5, owner: 0 })),
    // Two are so fresh that they still burst.
    splats: Array.from({ length: MAX_SPLATS }, (_, i) => ({
      id: MAX_DROPS + i,
      x: ((i * 0.618) % 1) * 12 - 6,
      y: 0,
      z: 55 - i,
      nx: 0,
      ny: 1,
      nz: 0,
      room: 14,
      age: i < MAX_SPLATS - 2 ? 5 : 0.2,
    })),
    // The newest are a bird and a drop that have just hit the water.
    ripples: Array.from({ length: MAX_RIPPLES }, (_, i) => ({
      id: MAX_DROPS + MAX_SPLATS + i,
      x: 30 - ((i * 5) % 17),
      y: WATER_LEVEL,
      z: -10 - ((i * 7) % 11),
      size: i === MAX_RIPPLES - 2 ? 1 : 0.3,
      age: i < MAX_RIPPLES - 2 ? 1.2 - i * 0.03 : 0.2,
    })),
    nextId: MAX_DROPS + MAX_SPLATS + MAX_RIPPLES,
  };
  const score = createScore();
  const landing: Landing = { x: 1, y: 0, z: 30, nx: 0, ny: 1, nz: 0, seconds: 1, willHit: false };
  const state: BirdState = { ...START };
  const people = createPeopleView();
  const poop = createPoopView();
  const furniture = createFurniture(FURNITURE);
  const marker = createTargetMarker();
  const attack = { ...createAttack(), target: 0 };
  const bird = new THREE.Group();
  const model = createBird(NANDAY);
  addSmallShadows(model.object);
  const loose = createLooseFeathers(NANDAY, SOLIDS).object;
  bird.add(model.object, loose, createContactSpot(NANDAY, SOLIDS).object);
  bird.visible = false;
  scene.add(people.object, poop.object, marker.object, furniture.object, bird);

  let buildings: ReturnType<typeof createBuildings>;
  const splatCam = createSplatCam({
    container: document.body,
    solids: SOLIDS,
    hidden: [...backdrop, bird, poop.marker, marker.object],
    prepare(camera) {
      people.update(life.people, camera, 1, 0);
      furniture.update(camera, camera.position, 0);
      buildings.update(camera.position, undefined, 'simple');
    },
  });
  return {
    ripples: life.ripples,
    /** Only where it is counted, because it would hide the city. */
    showBird: () => (bird.visible = true),
    update(camera: THREE.Camera) {
      furniture.update(camera, camera.position, 0);
      model.object.position.copy(camera.position).add(camera.getWorldDirection(new THREE.Vector3()));
      people.update(life.people, camera, 1, 0);
      poop.update(life, landing, 0);
      // Somebody in the picture is marked, so that the marker is drawn.
      const ahead = camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(8).add(camera.position);
      attack.target = life.people.reduce((a, b) => (Math.hypot(b.x - ahead.x, b.z - ahead.z) < Math.hypot(a.x - ahead.x, a.z - ahead.z) ? b : a)).id;
      marker.update(attack, state, life.people, camera, 1, 1);
    },
    hit(x: number, z: number, yaw: number, renderer: THREE.WebGLRenderer, shown: ReturnType<typeof createBuildings>) {
      buildings = shown;
      const distance = (person: { x: number; z: number }) => Math.hypot(person.x - x, person.z - z);
      const victim = life.people.reduce((a, b) => (distance(b) < distance(a) ? b : a));
      const before = { ...victim };
      Object.assign(victim, { reaction: 'outraged', reactionAge: 0.3, dirtyFor: 44.7, speed: 0 });
      score.hits++;
      score.lastHitPerson = victim.id;
      score.lastHitAge = 0.3;
      splatCam.update(life, score, createAttack(), { ...state, x: victim.x, z: victim.z, yaw }, 1);
      splatCam.render(renderer, scene);
      Object.assign(victim, before);
    },
  };
}

window.preview = drawSheet();
