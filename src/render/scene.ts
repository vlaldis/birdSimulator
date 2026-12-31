import * as THREE from 'three';
import type { Building } from '../sim/city';
import { MAX_TURN_RATE, type BirdState } from '../sim/flight';
import { CAMERA_NEAR, createChaseCamera } from './chase-camera';

/** Roll in the tightest turn, in radians. */
const MAX_BANK = 0.7;

/** Placeholder world: plain boxes for the buildings and a cone with wings for the bird. */
export function createView(
  container: HTMLElement,
  buildings: readonly Building[],
): (state: BirdState, frameSeconds: number) => void {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  container.append(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9fd0f0);
  scene.fog = new THREE.Fog(0x9fd0f0, 80, 320);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x667755, 2));
  const sun = new THREE.DirectionalLight(0xfff2d0, 2);
  sun.position.set(60, 100, 40);
  scene.add(sun);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200), new THREE.MeshLambertMaterial({ color: 0x6f7a72 }));
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  const boxes = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshLambertMaterial(),
    buildings.length,
  );
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  buildings.forEach(({ x, z, width, depth, height }, i) => {
    matrix.makeScale(width, height, depth);
    matrix.setPosition(x, height / 2, z);
    boxes.setMatrixAt(i, matrix);
    boxes.setColorAt(i, color.setHSL(0.05 + ((i * 13) % 10) / 100, 0.4, 0.6));
  });
  scene.add(boxes);

  const bird = createBird();
  scene.add(bird);

  const camera = new THREE.PerspectiveCamera(65, 1, CAMERA_NEAR, 600);
  const resize = () => {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  };
  window.addEventListener('resize', resize);
  resize();

  const follow = createChaseCamera(buildings);

  return (state, frameSeconds) => {
    bird.position.set(state.x, state.y, state.z);
    bird.rotation.set(state.pitch, -state.yaw, (-state.turnRate / MAX_TURN_RATE) * MAX_BANK);
    const { position, target } = follow(state, frameSeconds);
    camera.position.set(position.x, position.y, position.z);
    camera.lookAt(target.x, target.y, target.z);
    renderer.render(scene, camera);
  };
}

/** Placeholder in the real size of a nanday conure: 0.30 m long with a 0.40 m wingspan. Faces -Z. */
function createBird(): THREE.Group {
  const body = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.3, 8), new THREE.MeshLambertMaterial({ color: 0x2fae4a }));
  body.rotation.x = -Math.PI / 2;
  const wings = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, 0.012, 0.1),
    new THREE.MeshLambertMaterial({ color: 0xf2d13c }),
  );
  const bird = new THREE.Group();
  // Heading first, then pitch, then bank around the body.
  bird.rotation.order = 'YXZ';
  bird.add(body, wings);
  return bird;
}
