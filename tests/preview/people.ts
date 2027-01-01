import * as THREE from 'three';
import { createPeopleView } from '../../src/render/people/people';
import { DIRTY_TIME } from '../../src/sim/poop';
import type { Person } from '../../src/sim/street-life';

interface Shot {
  label: string;
  people: Partial<Person>[];
  /** Direction from the people to the camera. */
  from?: [x: number, y: number, z: number];
  /** Height of the picture in metres. */
  size?: number;
  /** Beyond 25 m the simple version is drawn. */
  distance?: number;
}

const COLUMNS = 4;
const CELL = { width: 600, height: 400 };
const SIDE = [1, 0.12, 0] as [number, number, number];

const walking = { speed: 1.4 };
const hit = (reactionAge: number, look = 3): Partial<Person> => ({
  reaction: 'outraged',
  reactionAge,
  dirtyFor: DIRTY_TIME - reactionAge,
  look,
});
/** People side by side, each with the changes that `vary` returns. */
const row = (count: number, vary: (i: number) => Partial<Person>, gap = 0.75) =>
  Array.from({ length: count }, (_, i): Partial<Person> => ({ x: (i - (count - 1) / 2) * gap, look: i, ...vary(i) }));
const paces = (speed: number): Partial<Person>[] =>
  row(5, () => ({}), 1.1).map(({ x }, i) => ({ x: 0, z: x!, look: 12, speed, stride: (i / 5) * 2 * Math.PI }));
const reaction = (ages: number[]) => row(ages.length, (i) => hit(ages[i]!, i + 2), 1);

const shots: Shot[] = [
  { label: 'Walk from the side', people: paces(1.4), from: SIDE },
  { label: 'Hurry from the side', people: paces(2.4), from: SIDE },
  { label: 'Standing', people: row(5, () => ({ speed: 0 })) },
  { label: 'Walk, seen from the feet', people: row(3, (i) => ({ ...walking, look: i + 40, stride: i * 2 }), 0.9), from: [0.2, -0.3, -1] },
  ...[0, 1, 2, 3].flatMap((group): Shot[] => {
    const people = row(6, (i) => ({ ...walking, look: group * 6 + i + 20, stride: i, height: 1.5 + 0.09 * i }));
    return [
      { label: 'Near', people },
      { label: 'The same people far away', people, distance: 30 },
    ];
  }),
  { label: 'Hands on head', people: reaction([0.03, 0.13, 0.25, 0.5, 0.75]), size: 3.1 },
  { label: 'Fist', people: reaction([1.1, 1.3, 1.42, 1.9, 2.9]), size: 3.1 },
  { label: 'Outrage from the side', people: [0.25, 0.5, 1.3, 1.42].map((age, i) => ({ ...hit(age, 5), x: 0, z: (i - 1.5) * 1.2 })), from: SIDE, size: 3.1 },
  { label: 'Outrage far away', people: reaction([0.25, 0.5, 1.3, 1.42, 1.9]), size: 3.1, distance: 30 },
  { label: 'Dirty', people: row(6, (i) => ({ ...walking, look: i + 30, stride: i, dirtyFor: 30 })), from: [0, 0.35, -1] },
  { label: 'Dirty from above', people: row(6, (i) => ({ ...walking, look: i + 30, stride: i, dirtyFor: 30 })), from: [0, 1.4, 1] },
  { label: 'Dirty from above, far away', people: row(6, (i) => ({ ...walking, look: i + 30, stride: i, dirtyFor: 30 })), from: [0, 1.4, 1], distance: 30 },
  { label: 'Backs', people: row(6, (i) => ({ ...walking, look: i + 30, stride: i })), from: [0, 0.35, 1] },
];

const person = (changes: Partial<Person>, id: number): Person => {
  const placed = {
    id,
    x: 0,
    z: 0,
    yaw: 0,
    speed: 0,
    walkSpeed: 1.4,
    from: 0,
    to: 1,
    side: 0,
    height: 1.74,
    look: id,
    stride: 0,
    reaction: 'none' as const,
    reactionAge: 0,
    dirtyFor: 0,
    ...changes,
  };
  return { ...placed, previousX: placed.x, previousZ: placed.z, previousYaw: placed.yaw };
};

/** The light of the city. */
function addLight(scene: THREE.Scene): void {
  scene.background = new THREE.Color(0xbfd9e6);
  scene.add(new THREE.HemisphereLight(0xdde6ff, 0xd8b48c, 1.9));
  const sun = new THREE.DirectionalLight(0xffdca6, 3.2);
  sun.position.set(6, 10, -6);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(1024);
  const area = sun.shadow.camera;
  area.left = area.bottom = -6;
  area.right = area.top = 6;
  scene.add(sun);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshLambertMaterial({ color: 0xe2d3bc }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
}

function drawSheet() {
  const sheet = document.createElement('canvas');
  sheet.width = COLUMNS * CELL.width;
  sheet.height = Math.ceil(shots.length / COLUMNS) * CELL.height;
  const context = sheet.getContext('2d')!;
  context.font = '20px sans-serif';
  context.fillStyle = '#10202c';

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(CELL.width, CELL.height);
  renderer.shadowMap.enabled = true;
  const scene = new THREE.Scene();
  addLight(scene);
  const view = createPeopleView();
  scene.add(view.object);

  const camera = new THREE.PerspectiveCamera(20, CELL.width / CELL.height, 0.1, 200);
  const middle = new THREE.Vector3(0, 0.95, 0);
  shots.forEach(({ label, people, from = [0.25, 0.15, -1], size = 2.9, distance = 8 }, i) => {
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(size / 2 / distance));
    camera.updateProjectionMatrix();
    camera.position.set(...from).setLength(distance).add(middle);
    camera.position.y = Math.max(camera.position.y, 0.15);
    camera.lookAt(middle);
    view.update(people.map(person), camera, 1);
    renderer.render(scene, camera);
    const x = (i % COLUMNS) * CELL.width;
    const y = Math.floor(i / COLUMNS) * CELL.height;
    context.drawImage(renderer.domElement, x, y);
    context.fillText(label, x + 10, y + 24);
  });
  return {
    picture: sheet.toDataURL('image/png'),
    report: [`${renderer.info.render.calls} draw calls with shadows, one of them the ground`],
    problems: [] as string[],
  };
}

// The same shape as in the other previews: tools/preview.mjs reads it.
(window as unknown as { preview: ReturnType<typeof drawSheet> }).preview = drawSheet();
