import * as THREE from 'three';
import { createContactSpot } from '../../src/render/bird/contact-spot';
import { createBird } from '../../src/render/bird/model';
import { createPose, poseBird, type BirdClock, type BirdMotion } from '../../src/render/bird/pose';
import { NANDAY } from '../../src/render/bird/species';
import { addPeck, addSwoop } from '../../src/render/bird/strike';
import { createBuildings, NEAR_DISTANCE } from '../../src/render/city/buildings';
import { addSmallShadows, createEnvironment } from '../../src/render/city/environment';
import { createGround } from '../../src/render/city/ground';
import { castersOf, createRiver } from '../../src/render/city/river';
import { CITY } from '../../src/sim/city';
import { CITY_DESIGN } from '../../src/sim/city-design';
import { STAND_HEIGHT, START } from '../../src/sim/flight';
import { RIVER } from '../../src/sim/river';
import { SOLIDS } from '../../src/sim/solids';
import type { Preview } from './preview';

const COLUMNS = 4;
const CELL = { width: 640, height: 480 };
/** Two cells in the size of a 720p game window. */
const GAME_CELL = { width: 1280, height: 720 };

const LEVEL: BirdMotion = { mode: 'flying', pitch: 0, speed: 14, turnRate: 0, landsIn: 0 };
const STANDING: BirdMotion = { mode: 'walking', pitch: 0, speed: 0, turnRate: 0, landsIn: 0 };
const WALKING: BirdMotion = { ...STANDING, speed: 1 };
const FALLING: BirdMotion = { ...STANDING, mode: 'falling', landsIn: 0.5 };
const LANDING: BirdMotion = { ...STANDING, mode: 'landing', pitch: -0.3, speed: 4 };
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
  swoops?: boolean;
  /** Seconds since the beak began to snap. */
  peck?: number;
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
  ...[1.2, 1.1, 1, 0.9].map((landsIn): Shot => ({
    label: `Somersault, ${landsIn} s left`,
    from: REAR,
    motion: { ...FALLING, landsIn },
    time: 1.3 - landsIn,
    size: 1.1,
  })),
  { label: 'Landing, side', from: [-1, 0.05, 0], motion: LANDING, phase: 0.6, size: 1.2 },
  { label: 'Landing, behind', from: REAR, motion: LANDING, phase: 2.6, size: 1.2 },
  { label: 'Landing, front', from: [-0.8, 0.1, -1], motion: LANDING, phase: 0, size: 1.2 },
  { label: 'Swoop, side', from: [-1, 0.1, 0], motion: { ...LEVEL, pitch: -0.4, speed: 18 }, swoops: true, size: 1.1 },
  { label: 'Swoop, front', from: [-0.5, 0.2, -1], motion: { ...LEVEL, pitch: -0.4, speed: 18 }, swoops: true, size: 1.1 },
  { label: 'Peck in the air', from: [-1, 0.1, 0], motion: LEVEL, peck: 0.05, size: 1.2 },
  ...[0.03, 0.06, 0.1, 0.18, 0.21].map((peck): Shot => ({
    label: `Peck on the ground, ${peck} s`,
    from: [-1, 0.1, 0],
    target: [0, 0.2, -0.4],
    motion: STANDING,
    time: CALM,
    peck,
    size: 1.5,
  })),
  { label: 'Taking off', from: [-0.8, 0.1, -1], motion: TAKING_OFF, phase: 0.9, time: 0.2, size: 1.2 },
];
/** In the city, as the game camera sees the bird. */
const gameShots = [
  { label: 'Game camera, level', motion: LEVEL, at: [0, 14, 60], behind: 1.3, above: 0.45 },
  { label: 'Underside from below', motion: LEVEL, at: [0, 14, 60], behind: 0.8, above: -0.8 },
  { label: 'Ground camera, in the sun', motion: STANDING, at: [-6, STAND_HEIGHT, 22], behind: 0.62, above: 0.16 },
  { label: 'Ground camera, in the shade', motion: STANDING, at: [6.2, STAND_HEIGHT, 8.2], behind: 0.62, above: 0.16 },
] as const;
const GAME_COLUMNS = 2;

function drawSheet(): Preview {
  const rows = Math.ceil(shots.length / COLUMNS);
  const sheet = document.createElement('canvas');
  sheet.width = COLUMNS * CELL.width;
  sheet.height = rows * CELL.height + (gameShots.length / GAME_COLUMNS) * GAME_CELL.height;
  const context = sheet.getContext('2d')!;

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  // The light of the game.
  const scene = new THREE.Scene();
  const environment = createEnvironment(scene, renderer);
  environment.update(0, 0, 0);
  const bird = createBird(NANDAY);
  const pose = createPose();
  const clock = (phase = MID_STROKE, stride = 0, time = 0): BirdClock => ({ flap: phase, bounces: 0, stride, time, fall: 1.3, turns: 2 });
  addSmallShadows(bird.object);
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
    const motion = shot.motion ?? LEVEL;
    Object.assign(pose, createPose());
    poseBird(clock(shot.phase, shot.stride, shot.time), motion, pose);
    if (shot.swoops) addSwoop(1, motion.pitch, 0, pose);
    if (shot.peck !== undefined) addPeck({ phase: 'peck', age: shot.peck, angle: 0, reach: 0.25 }, motion.mode === 'walking', pose);
    bird.applyPose(pose);
    target.set(...(shot.target ?? [0, 0, 0])).multiplyScalar(NANDAY.length);
    const height = (shot.size ?? 1) * NANDAY.length;
    const distance = height / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    camera.position.set(...shot.from).setLength(distance).add(target);
    camera.lookAt(target);
    draw(camera, shot.label, (i % COLUMNS) * CELL.width, Math.floor(i / COLUMNS) * CELL.height, CELL);
  });

  // In the game the bird is rarely seen against the sky.
  const city = createBuildings(CITY_DESIGN, NEAR_DISTANCE, castersOf(RIVER));
  const spot = createContactSpot(NANDAY, SOLIDS);
  scene.add(createGround(CITY, RIVER), createRiver(RIVER).object, city.object, spot.object);
  const gameCamera = new THREE.PerspectiveCamera(65, 1, 0.03, 600);
  gameShots.forEach(({ label, motion, at: [x, y, z], behind, above }, i) => {
    bird.object.position.set(x, y, z);
    spot.update({ ...START, x, y, z });
    gameCamera.position.set(x, y + above, z + behind);
    gameCamera.lookAt(x, y, z - behind / 2);
    city.update(gameCamera.position);
    environment.update(x, z, 0);
    bird.applyPose(poseBird(clock(undefined, 0, CALM), motion, Object.assign(pose, createPose())));
    const top = rows * CELL.height + Math.floor(i / GAME_COLUMNS) * GAME_CELL.height;
    draw(gameCamera, label, (i % GAME_COLUMNS) * GAME_CELL.width, top, GAME_CELL);
  });
  return { picture: sheet.toDataURL('image/png'), report: [], problems: [] };
}

window.preview = drawSheet();
