import * as THREE from 'three';
import { createBird } from '../../src/render/bird/model';
import { createPose, poseBird, type BirdClock, type BirdMotion } from '../../src/render/bird/pose';
import { NANDAY } from '../../src/render/bird/species';
import { STAND_HEIGHT } from '../../src/sim/flight';

declare global {
  interface Window {
    /** Contact sheet as a PNG data URL; read by `tools/preview-bird.mjs`. */
    birdPreview: string;
  }
}

const COLUMNS = 4;
const CELL = { width: 640, height: 480 };
/** Two cells in the size of a 720p game window. */
const GAME_CELL = { width: 1280, height: 720 };

const LEVEL: BirdMotion = { mode: 'flying', pitch: 0, speed: 14, turnRate: 0, landsIn: 0 };
const STANDING: BirdMotion = { mode: 'walking', pitch: 0, speed: 0, turnRate: 0, landsIn: 0 };
const WALKING: BirdMotion = { ...STANDING, speed: 1 };
const FALLING: BirdMotion = { ...STANDING, mode: 'falling', landsIn: 0.5 };
const TAKING_OFF: BirdMotion = { ...STANDING, mode: 'takingOff', pitch: 0.3 };
/** Long after landing, when the bird has come to its senses. */
const CALM = 10;
/** Wings level with the body in the middle of the downstroke. */
const MID_STROKE = Math.PI / 2;

interface Shot {
  label: string;
  motion?: BirdMotion;
  phase?: number;
  stride?: number;
  /** Seconds in this mode. */
  time?: number;
  /** Direction to the camera; -Z is in front of the bird. */
  from: [number, number, number];
  /** Point to look at, in bird lengths from the body centre. */
  target?: [number, number, number];
  /** Height of the picture in bird lengths. */
  size?: number;
}

const REAR: [number, number, number] = [0.75, 0.55, 1.4];
const shots: Shot[] = [
  { label: 'Side', from: [-1, 0.05, 0], target: [0, 0, 0.1], size: 0.9 },
  { label: 'Front', from: [0, 0.1, -1], size: 1.05 },
  { label: 'Top', from: [0, 1, 0.001], target: [0, 0, 0.1], size: 1.15 },
  { label: 'Below', from: [0, -1, 0.001], target: [0, 0, 0.1], size: 1.15 },
  { label: 'Rear three-quarter', from: REAR, target: [0, 0, 0], size: 1.05 },
  { label: 'Front three-quarter', from: [-0.8, 0.35, -1], size: 0.95 },
  { label: 'Head', from: [-1, 0.15, -0.55], target: [0, 0.01, -0.23], size: 0.3 },
  { label: 'Right turn', from: [0, 0.4, 1], motion: { ...LEVEL, turnRate: 1.5 }, size: 1.25 },
  { label: 'Level, wings up', from: REAR, phase: 0, size: 1.1 },
  { label: 'Level, downstroke', from: REAR, phase: Math.PI / 2, size: 1.1 },
  { label: 'Level, wings down', from: REAR, phase: Math.PI, size: 1.1 },
  { label: 'Level, upstroke', from: REAR, phase: (Math.PI * 3) / 2, size: 1.1 },
  { label: 'Climb', from: [-1, 0.2, 0.4], phase: 0.5, motion: { ...LEVEL, pitch: 0.75, speed: 11, turnRate: 0 }, size: 1.2 },
  { label: 'Glide', from: [-0.9, 0.7, 1], motion: { ...LEVEL, pitch: -0.35 }, size: 1.1 },
  { label: 'Steep dive', from: [-0.9, 0.7, 1], motion: { ...LEVEL, pitch: -0.75, speed: 22 }, size: 1.1 },
  { label: 'Left turn', from: [0, 0.4, 1], motion: { ...LEVEL, turnRate: -1.5 }, size: 1.25 },
  { label: 'Standing, side', from: [-1, 0.05, 0], motion: STANDING, time: CALM, target: [0, 0, 0.1], size: 0.85 },
  { label: 'Standing, front', from: [-0.5, 0.2, -1], motion: STANDING, time: CALM, size: 0.75 },
  { label: 'Standing, behind', from: REAR, motion: STANDING, time: CALM, target: [0, 0, 0.05], size: 0.85 },
  { label: 'Just landed', from: [-0.6, 0.2, -1], motion: STANDING, time: 0.65, size: 0.75 },
  { label: 'Walking, right foot forward', from: [-1, 0.05, 0], motion: WALKING, time: CALM, target: [0, 0, 0.1], size: 0.85 },
  { label: 'Walking, left foot forward', from: [-0.5, 0.2, -1], motion: WALKING, time: CALM, stride: 0.55, size: 0.75 },
  { label: 'Somersault', from: [-0.7, 0.2, -1], motion: FALLING, time: 0.8, size: 1.1 },
  { label: 'Taking off', from: [-0.8, 0.1, -1], motion: TAKING_OFF, phase: 0.9, time: 0.2, size: 1.2 },
];
const gameShots = [
  { label: 'Game camera, level', motion: LEVEL, height: 14, behind: 1.3, above: 0.45 },
  { label: 'Ground camera, standing', motion: STANDING, height: STAND_HEIGHT, behind: 0.62, above: 0.16 },
];

function createScene(): THREE.Scene {
  // Background and lights of the game scene.
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9fd0f0);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x667755, 2));
  const sun = new THREE.DirectionalLight(0xfff2d0, 2);
  sun.position.set(60, 100, 40);
  scene.add(sun);
  return scene;
}

/** Ground at height 0 with houses on both sides. */
function createStreet(): THREE.Group {
  const street = new THREE.Group();
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200), new THREE.MeshLambertMaterial({ color: 0x6f7a72 }));
  ground.rotation.x = -Math.PI / 2;
  street.add(ground);
  const box = new THREE.BoxGeometry(16, 1, 16);
  for (let i = 0; i < 12; i++) {
    const height = 9 + ((i * 7) % 11);
    const color = new THREE.Color().setHSL(0.05 + (i % 4) / 40, 0.4, 0.6);
    const house = new THREE.Mesh(box, new THREE.MeshLambertMaterial({ color }));
    house.scale.y = height;
    house.position.set(i % 2 ? 15 : -15, height / 2, -15 - Math.floor(i / 2) * 30);
    street.add(house);
  }
  return street;
}

function drawSheet(): string {
  const rows = Math.ceil(shots.length / COLUMNS);
  const sheet = document.createElement('canvas');
  sheet.width = COLUMNS * CELL.width;
  sheet.height = rows * CELL.height + GAME_CELL.height;
  const context = sheet.getContext('2d')!;

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  const scene = createScene();
  const bird = createBird(NANDAY);
  const pose = createPose();
  const clock = (phase = MID_STROKE, stride = 0, time = 0): BirdClock => ({ flap: phase, stride, time, fall: 1.3, turns: 2 });
  scene.add(bird.object);

  const draw = (camera: THREE.PerspectiveCamera, label: string, x: number, y: number, size: typeof CELL) => {
    renderer.setSize(size.width, size.height);
    camera.aspect = size.width / size.height;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    context.drawImage(renderer.domElement, x, y);
    context.strokeStyle = '#ffffff';
    context.strokeRect(x, y, size.width, size.height);
    context.font = '24px sans-serif';
    context.fillStyle = '#10202c';
    context.fillText(label, x + 14, y + 32);
  };

  const camera = new THREE.PerspectiveCamera(20, 1, 0.01, 20);
  const target = new THREE.Vector3();
  shots.forEach((shot, i) => {
    bird.applyPose(poseBird(clock(shot.phase, shot.stride, shot.time), shot.motion ?? LEVEL, pose));
    target.set(...(shot.target ?? [0, 0, 0])).multiplyScalar(NANDAY.length);
    const height = (shot.size ?? 1) * NANDAY.length;
    const distance = height / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    camera.position.set(...shot.from).setLength(distance).add(target);
    camera.lookAt(target);
    draw(camera, shot.label, (i % COLUMNS) * CELL.width, Math.floor(i / COLUMNS) * CELL.height, CELL);
  });

  // In the game the bird is rarely seen against the sky.
  const street = createStreet();
  scene.add(street);
  const gameCamera = new THREE.PerspectiveCamera(65, 1, 0.03, 600);
  gameShots.forEach(({ label, motion, height, behind, above }, i) => {
    street.position.y = -height;
    gameCamera.position.set(0, above, behind);
    gameCamera.lookAt(0, 0, -behind / 2);
    bird.applyPose(poseBird(clock(undefined, 0, CALM), motion, pose));
    draw(gameCamera, label, i * GAME_CELL.width, rows * CELL.height, GAME_CELL);
  });
  return sheet.toDataURL('image/png');
}

window.birdPreview = drawSheet();
