import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MeshBuilder } from './mesh-builder';

describe('buildSided', () => {
  // Above the gap between two houses only opposite walls face the camera.
  const houses = [
    { x: -45, z: 195, height: 20 },
    { x: -15, z: 195, height: 26 },
  ];

  it('draws every face that the camera can see, from anywhere', () => {
    const mesh = new MeshBuilder();
    for (const { x, z, height } of houses) mesh.box([x - 8, 0, z - 8], [x + 8, height, z + 8], new THREE.Color());
    const { geometry, update } = mesh.buildSided();
    const index = geometry.getIndex()!;
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    const corner = new THREE.Vector3();
    const facing = new THREE.Vector3();
    const all = index.count / 4;
    let least = Infinity;
    for (let x = -80; x <= 20; x += 5) {
      for (let z = 130; z <= 230; z += 4) {
        for (const y of [5, 23, 40, 80]) {
          const camera = new THREE.Vector3(x, y, z);
          update(camera);
          const { start, count } = geometry.drawRange;
          least = Math.min(least, count);
          const drawn = new Set(index.array.slice(start, start + count));
          for (let quad = 0; quad < position.count / 4; quad++) {
            corner.fromBufferAttribute(position, quad * 4);
            facing.fromBufferAttribute(normal, quad * 4);
            const isVisible = facing.dot(corner.subVectors(camera, corner)) > 0;
            if (isVisible && !drawn.has(quad * 4)) expect.fail(`face ${quad} is missing from ${x}, ${y}, ${z}`);
          }
        }
      }
    }
    expect(least).toBeLessThan(all * 0.7);
  });

  it('leaves out only fine detail when asked to', () => {
    const mesh = new MeshBuilder();
    const color = new THREE.Color();
    mesh.box([0, 0, 0], [1, 1, 1], color);
    mesh.asFine(() => mesh.box([2, 0, 0], [3, 1, 1], color));
    const { geometry, update } = mesh.buildSided();
    const highest = (withFine: boolean) => {
      update(new THREE.Vector3(9, 9, 9), withFine);
      const { start, count } = geometry.drawRange;
      return { faces: count / 6, last: Math.max(...geometry.getIndex()!.array.slice(start, start + count)) };
    };
    expect(highest(true)).toEqual({ faces: 6, last: 39 });
    expect(highest(false)).toEqual({ faces: 3, last: 19 });
  });
});
