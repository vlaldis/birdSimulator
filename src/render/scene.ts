import * as THREE from 'three';
import type { BirdState } from '../sim/flight';

const BLOCK = 30;
const BLOCKS_PER_SIDE = 14;

/** Placeholder world: a grid of blocks and a cone for the bird. */
export function createView(container: HTMLElement) {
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

  const buildings = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshLambertMaterial(),
    BLOCKS_PER_SIDE ** 2,
  );
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  for (let i = 0; i < buildings.count; i++) {
    const column = i % BLOCKS_PER_SIDE;
    const row = Math.floor(i / BLOCKS_PER_SIDE);
    const height = 8 + ((i * 37) % 23);
    matrix.makeScale(16, height, 16);
    // Half a block off centre leaves a street along the start direction.
    matrix.setPosition((column - BLOCKS_PER_SIDE / 2 + 0.5) * BLOCK, height / 2, (row - BLOCKS_PER_SIDE / 2 + 0.5) * BLOCK);
    buildings.setMatrixAt(i, matrix);
    buildings.setColorAt(i, color.setHSL(0.05 + ((i * 13) % 10) / 100, 0.4, 0.6));
  }
  scene.add(buildings);

  const body = new THREE.Mesh(new THREE.ConeGeometry(0.5, 2, 8), new THREE.MeshLambertMaterial({ color: 0x2fae4a }));
  body.rotation.x = -Math.PI / 2;
  const bird = new THREE.Group();
  bird.add(body);
  scene.add(bird);

  const camera = new THREE.PerspectiveCamera(65, 1, 0.1, 600);
  const resize = () => {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  };
  window.addEventListener('resize', resize);
  resize();

  return (state: BirdState) => {
    bird.position.set(state.x, state.y, state.z);
    bird.rotation.y = -state.yaw;
    camera.position.set(state.x - Math.sin(state.yaw) * 8, state.y + 3, state.z + Math.cos(state.yaw) * 8);
    camera.lookAt(bird.position);
    renderer.render(scene, camera);
  };
}
