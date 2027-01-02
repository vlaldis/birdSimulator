import * as THREE from 'three';
import { createEnvironment } from '../../src/render/city/environment';
import { hasOption, lookOf } from '../../src/render/people/looks';
import { createPeopleView } from '../../src/render/people/people';
import { PECK_SAFE_TIME } from '../../src/sim/attack';
import { DIRTY_TIME } from '../../src/sim/poop';
import type { Person } from '../../src/sim/street-life';
import type { Preview } from './preview';

interface Shot {
  label: string;
  people: Partial<Person>[];
  /** Direction from the people to the camera. */
  from?: [x: number, y: number, z: number];
  /** Height of the picture in metres. */
  size?: number;
  /** Beyond 25 m the simple version is drawn. */
  distance?: number;
  /** Clock of the people on the benches. */
  seconds?: number;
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
const pecked = (reactionAge: number, look = 3): Partial<Person> => ({
  reaction: 'startled',
  reactionAge,
  peckSafeFor: PECK_SAFE_TIME - reactionAge,
  look,
});
/** People side by side, each with the changes that `vary` returns. */
const row = (count: number, vary: (i: number) => Partial<Person>, gap = 0.75) =>
  Array.from({ length: count }, (_, i): Partial<Person> => ({ x: (i - (count - 1) / 2) * gap, look: i, ...vary(i) }));
const paces = (speed: number): Partial<Person>[] =>
  row(5, () => ({}), 1.1).map(({ x }, i) => ({ x: 0, z: x!, look: 12, speed, stride: (i / 5) * 2 * Math.PI }));
const reaction = (ages: number[]) => row(ages.length, (i) => hit(ages[i]!, i + 2), 1);

/** Strides that give each pastime on a bench: watching, swinging feet, a phone, a newspaper. */
const PASTIMES = [0.1, 0.27, 0.4, 0.53];
/** People on benches, two on each, with the changes that `vary` returns. */
const sitters = (count: number, vary: (i: number) => Partial<Person>) =>
  row(count, (i) => ({ x: Math.floor(i / 2) * 2 + (i % 2) * 0.8 - (count - 1) * 0.5 + 0.1, seat: i, stride: PASTIMES[i % 4]!, ...vary(i) }));
/** One person on a bench after another, along the line of sight from the side. */
const sitterFromSide = (changes: Partial<Person>, label: string, from = SIDE): Shot => ({
  label, people: [{ seat: 0, stride: PASTIMES[0]!, look: 5, x: 0, ...changes }], from, size: 2.3,
});
const HIGH = [0.5, 1.2, 1] as [number, number, number];
const BEHIND = [0.3, 0.3, 1] as [number, number, number];
const up = [0, 0.06, 0.12, 0.2, 0.35];
const down = [2.4, 2.55, 2.7, 2.85, 2.99];

const shots: Shot[] = [
  ...[0, 1, 2].map((t): Shot => ({ label: `Sitting, clock ${t * 3}`, people: sitters(4, (i) => ({ look: i + 2 })), seconds: t * 3 })),
  { label: 'Sitting, other people', people: sitters(4, (i) => ({ look: i + 24, stride: PASTIMES[(i + 1) % 4]!, height: 1.5 + 0.15 * i })) },
  { label: 'Sitting from behind', people: sitters(4, (i) => ({ look: i + 30 })), from: BEHIND },
  { label: 'Sitting from above', people: sitters(4, (i) => ({ look: i + 30 })), from: HIGH },
  { label: 'Sitting from above in front', people: sitters(4, (i) => ({ look: i + 8 })), from: [0.3, 1.2, -1] },
  { label: 'Sitting, far away', people: sitters(4, (i) => ({ look: i + 2 })), distance: 30 },
  ...[1.5, 1.74, 1.95].map((height) => sitterFromSide({ height }, `Height ${height}`)),
  sitterFromSide({ stride: PASTIMES[3]!, look: 12 }, 'Newspaper from the side'),
  ...[0, 1, 2, 3].map((i) => sitterFromSide({ look: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19].filter((look) => hasOption(lookOf(look), 'skirt'))[i]!, stride: PASTIMES[i]! }, 'Skirt', i % 2 ? SIDE : [0.6, 0.3, -1])),
  ...up.map((age) => sitterFromSide(hit(age, 5), `Hit ${age}`)),
  ...up.map((age) => sitterFromSide(pecked(age, 5), `Pecked ${age}`)),
  ...down.map((age) => sitterFromSide(hit(age, 5), `Sits down after the fist ${age}`)),
  ...down.map((age) => sitterFromSide(pecked(age, 5), `Sits down after the fright ${age}`)),
  { label: 'Jumping up from behind', people: sitters(4, (i) => hit(up[i]!, i + 2)), from: BEHIND },
  { label: 'Sitting down from behind', people: sitters(4, (i) => hit(down[i + 1]!, i + 2)), from: BEHIND },
  { label: 'Jumping up from above', people: sitters(4, (i) => pecked(up[i]!, i + 2)), from: HIGH },
  { label: 'Sitting down from above', people: sitters(4, (i) => pecked(down[i + 1]!, i + 2)), from: HIGH },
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
  { label: 'Startled', people: row(5, (i) => pecked([0.05, 0.15, 0.28, 0.42, 0.55][i]!, i + 2), 1.15), size: 3.6 },
  { label: 'Startled, looking around', people: row(5, (i) => pecked([0.7, 1, 1.5, 2, 2.9][i]!, i + 2), 1), size: 3.1 },
  { label: 'Startled from the side', people: [0.15, 0.28, 0.5, 1].map((age, i) => ({ ...pecked(age, 5), x: 0, z: (i - 1.5) * 1.3 })), from: SIDE, size: 3.6 },
  {
    label: 'Startled, then hit by a drop',
    people: row(5, (i) => {
      const age = [0, 0.05, 0.12, 0.25, 0.5][i]!;
      return { ...hit(age, 4), peckSafeFor: PECK_SAFE_TIME - 1 - age };
    }, 1),
    size: 3.1,
  },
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
    seat: -1,
    height: 1.74,
    look: id,
    stride: 0,
    reaction: 'none' as const,
    reactionAge: 0,
    dirtyFor: 0,
    peckSafeFor: 0,
    provokedBy: -1,
    ...changes,
  };
  return { ...placed, previousX: placed.x, previousZ: placed.z, previousYaw: placed.yaw };
};

function drawSheet(): Preview {
  const sheet = document.createElement('canvas');
  sheet.width = COLUMNS * CELL.width;
  sheet.height = Math.ceil(shots.length / COLUMNS) * CELL.height;
  const context = sheet.getContext('2d')!;
  context.font = '20px sans-serif';
  context.fillStyle = '#10202c';

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(CELL.width, CELL.height);
  const scene = new THREE.Scene();
  const environment = createEnvironment(scene, renderer);
  environment.update(0, 0, 0);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshLambertMaterial({ color: 0xe2d3bc }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  const view = createPeopleView();
  scene.add(view.object);
  // Two stand-ins for the real benches, each with two seats.
  const benches = new THREE.InstancedMesh(new THREE.BoxGeometry(1.6, 0.45, 0.4), new THREE.MeshLambertMaterial({ color: 0x9a6a42 }), 8);
  benches.castShadow = benches.receiveShadow = true;
  benches.frustumCulled = false;
  scene.add(benches);
  const place = new THREE.Matrix4();

  const camera = new THREE.PerspectiveCamera(20, CELL.width / CELL.height, 0.1, 200);
  const middle = new THREE.Vector3(0, 0.95, 0);
  let clock = 0;
  shots.forEach(({ label, people, from = [0.25, 0.15, -1], size = 2.9, distance = 8, seconds = 0 }, i) => {
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(size / 2 / distance));
    camera.updateProjectionMatrix();
    camera.position.set(...from).setLength(distance).add(middle);
    camera.position.y = Math.max(camera.position.y, 0.15);
    camera.lookAt(middle);
    const drawn = people.map(person);
    benches.count = 0;
    for (const { seat, x, z } of drawn) {
      if (seat >= 0 && seat % 2 === 0) benches.setMatrixAt(benches.count++, place.makeTranslation(x + 0.4, 0.225, z + 0.35));
    }
    benches.instanceMatrix.needsUpdate = true;
    view.update(drawn, camera, 1, seconds - clock);
    clock = seconds;
    renderer.render(scene, camera);
    const x = (i % COLUMNS) * CELL.width;
    const y = Math.floor(i / COLUMNS) * CELL.height;
    context.drawImage(renderer.domElement, x, y);
    context.fillText(label, x + 10, y + 24);
  });
  return { picture: sheet.toDataURL('image/png'), report: [], problems: [] };
}

window.preview = drawSheet();
