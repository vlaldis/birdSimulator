import * as THREE from 'three';
import type { Building } from '../sim/city';
import type { BirdState } from '../sim/flight';

/** Placeholder world: plain boxes for the buildings and a cone for the bird. */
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
