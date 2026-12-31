import * as THREE from 'three';
import { createBuildings, NEAR_DISTANCE } from '../../src/render/city/buildings';
import { createEnvironment } from '../../src/render/city/environment';
import { createGround } from '../../src/render/city/ground';
import { styleOf } from '../../src/render/city/style';
import { CITY } from '../../src/sim/city';
import { CITY_DESIGN } from '../../src/sim/city-design';

declare global {
  interface Window {
    /** Contact sheet and measurements; read by `tools/preview.mjs`. */
    preview: Preview;
  }
}

interface Preview {
  /** PNG data URL. */
  picture: string;
  report: string[];
  /** Reasons to fail, such as an exceeded budget. */
  problems: string[];
}

type Point = [x: number, y: number, z: number];

interface Shot {
  label: string;
  camera: Point;
  target: Point;
  /** Draws every building in the same detail, whatever its distance. */
  detail?: 'near' | 'far';
}

const COLUMNS = 2;
const CELL = { width: 1280, height: 720 };
const MAX_DRAW_CALLS = 200;
/** For the city alone: a frame may have 500,000, and birds, people, trees and cars need their share. */
const MAX_TRIANGLES = 400_000;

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
  { label: 'Skimming a terrace', camera: [40, 25, -5], target: [15, 12, -15] },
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
  const buildings = createBuildings(CITY_DESIGN);
  const detailed = { near: createBuildings(CITY_DESIGN, Infinity), far: createBuildings(CITY_DESIGN, 0) };
  scene.add(createGround(CITY));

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
    renderer.render(scene, camera);
    scene.remove(shown.object);

    const { calls, triangles, line } = measure(shot.label);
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

  // The most expensive views anywhere in the city, looking slightly down. Only counted, not drawn: thousands of
  // full frames at once are too much for the graphics card.
  const gl = renderer.getContext();
  gl.drawElements = gl.drawArrays = () => {};
  (gl as WebGL2RenderingContext).drawElementsInstanced = () => {};
  scene.add(buildings.object);
  const worst = { calls: { calls: 0, triangles: 0, line: '' }, triangles: { calls: 0, triangles: 0, line: '' } };
  const forward = new THREE.Vector3();
  for (let x = -180; x <= 180; x += 30) {
    for (let z = -180; z <= 180; z += 30) {
      for (const height of [2, 20, 45]) {
        // Arriving from all sides leaves as much in full detail as possible.
        for (const [dx, dz] of [[10, 0], [-10, 0], [0, 10], [0, -10], [0, 0]] as const) {
          buildings.update(camera.position.set(x + dx, height, z + dz));
        }
        for (let turn = 0; turn < 8; turn++) {
          const yaw = (turn * Math.PI) / 4;
          forward.set(Math.sin(yaw), -0.25, -Math.cos(yaw)).add(camera.position);
          camera.lookAt(forward);
          environment.update(x, z, yaw);
          renderer.render(scene, camera);
          const measured = measure(`from (${x}, ${height}, ${z}) at ${turn * 45} degrees`);
          if (measured.calls > worst.calls.calls) worst.calls = measured;
          if (measured.triangles > worst.triangles.triangles) worst.triangles = measured;
        }
      }
    }
  }
  report.push(`Most draw calls ${worst.calls.line}`, `Most triangles ${worst.triangles.line}`);
  if (worst.calls.calls > MAX_DRAW_CALLS) problems.push(`Over budget - ${worst.calls.line}`);
  if (worst.triangles.triangles > MAX_TRIANGLES) problems.push(`Over budget - ${worst.triangles.line}`);
  return { picture: sheet.toDataURL('image/png'), report, problems };
}

window.preview = drawSheet();
