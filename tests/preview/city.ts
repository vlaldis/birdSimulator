import * as THREE from 'three';
import { createEnvironment } from '../../src/render/city/environment';
import { CITY } from '../../src/sim/city';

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
}

const COLUMNS = 2;
const CELL = { width: 1280, height: 720 };
const MAX_DRAW_CALLS = 200;
const MAX_TRIANGLES = 500_000;

/** Streets cross at the origin; the nearest walls stand at 7 m. */
const shots: Shot[] = [
  { label: 'Beside a wall at 2 m', camera: [5, 6.7, 24], target: [7.5, 5.8, 19] },
  { label: 'Shop from walking height', camera: [2, 0.8, 21], target: [7, 1.6, 15] },
  { label: 'Street at 5 m', camera: [0, 5, 27], target: [0, 4, 0] },
  { label: 'Street at 20 m', camera: [0, 20, 60], target: [0, 16, 30] },
  { label: 'Roofs', camera: [-3, 36, 32], target: [15, 26, 5] },
  { label: 'Crossing', camera: [-8, 14, 16], target: [0, 0, 0] },
  { label: 'Skyline from 60 m', camera: [40, 60, 190], target: [0, 40, 60] },
  { label: 'City edge', camera: [150, 22, 245], target: [190, 8, 205] },
];

/** Plain boxes until there are real buildings. */
function createBoxes(): THREE.Object3D {
  const boxes = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    // Back faces, the default, would leave a line of light along the shaded walls.
    new THREE.MeshLambertMaterial({ shadowSide: THREE.FrontSide }),
    CITY.length,
  );
  const palette = [0xe8b48c, 0xe9d3a3, 0xd98f78, 0xcfd6c0, 0xf0e2c8].map((color) => new THREE.Color(color));
  const matrix = new THREE.Matrix4();
  CITY.forEach(({ x, z, width, depth, height }, i) => {
    matrix.makeScale(width, height, depth).setPosition(x, height / 2, z);
    boxes.setMatrixAt(i, matrix);
    boxes.setColorAt(i, palette[(i * 7) % palette.length]!);
  });
  boxes.castShadow = boxes.receiveShadow = true;
  return boxes;
}

function createPlainGround(): THREE.Object3D {
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600), new THREE.MeshLambertMaterial({ color: 0x8b8d88 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  return ground;
}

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
  scene.add(createPlainGround(), createBoxes());

  // The lens of the game camera.
  const camera = new THREE.PerspectiveCamera(65, CELL.width / CELL.height, 0.03, 600);
  const report: string[] = [];
  const problems: string[] = [];
  shots.forEach((shot, i) => {
    camera.position.set(...shot.camera);
    camera.lookAt(...shot.target);
    const yaw = Math.atan2(shot.target[0] - shot.camera[0], shot.camera[2] - shot.target[2]);
    environment.update(shot.camera[0], shot.camera[2], yaw);
    renderer.render(scene, camera);

    // Three.js counts the shadow pass too.
    const { calls, triangles } = renderer.info.render;
    const line = `${shot.label}: ${calls} draw calls, ${triangles} triangles`;
    report.push(line);
    if (calls > MAX_DRAW_CALLS || triangles > MAX_TRIANGLES) problems.push(`Over budget - ${line}`);

    const x = (i % COLUMNS) * CELL.width;
    const y = Math.floor(i / COLUMNS) * CELL.height;
    context.drawImage(renderer.domElement, x, y);
    context.fillStyle = '#ffffffb0';
    context.fillRect(x, y, context.measureText(line).width + 28, 44);
    context.fillStyle = '#10202c';
    context.fillText(line, x + 14, y + 31);
  });
  return { picture: sheet.toDataURL('image/png'), report, problems };
}

window.preview = drawSheet();
