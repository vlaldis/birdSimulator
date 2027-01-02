import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CITY, type Building } from '../../sim/city';
import { RIVER, RIVER_SOLIDS, WATER_LEVEL } from '../../sim/river';
import { createGround } from './ground';
import { contains } from './outline';
import { createRiver } from './river';

const { bridges, cells, water } = RIVER;
const houses = CITY.filter(({ x, z }) => !cells.some((cell) => cell.x === x && cell.z === z));
const decks = bridges.map(({ deck }) => deck);
const solids = RIVER_SOLIDS.filter((box) => !box.water);
const piers = bridges.flatMap(({ solids: parts }) => parts.filter(({ base = 0 }) => base < WATER_LEVEL));
/** Parts may stick out this far from what the bird collides with. The rest is for rounding. */
const OVERHANG = 0.06 + 1e-4;
const RAILING_TOP = 1;

const isIn = (areas: readonly Building[], x: number, z: number) => areas.some((area) => contains(area, x, z));
const meshesOf = (object: THREE.Object3D) => {
  const meshes: THREE.Mesh[] = [];
  object.traverse((part) => part instanceof THREE.Mesh && meshes.push(part));
  return meshes;
};
function* trianglesOf(mesh: THREE.Mesh): Generator<[THREE.Vector3, THREE.Vector3, THREE.Vector3]> {
  const position = mesh.geometry.getAttribute('position');
  const index = mesh.geometry.getIndex();
  const corner = (i: number) => new THREE.Vector3().fromBufferAttribute(position, index ? index.getX(i) : i);
  for (let i = 0; i < (index?.count ?? position.count); i += 3) yield [corner(i), corner(i + 1), corner(i + 2)];
}
const triangles = meshesOf(createGround(houses, RIVER)).flatMap((mesh) => [...trianglesOf(mesh)]);

describe('the ground around the river', () => {
  const flat = triangles.filter((corners) => corners.every(({ y }) => y === 0));
  /** Whether something on y = 0 covers the place. */
  const isCovered = (x: number, z: number) =>
    flat.some(([a, b, c]) => {
      const side = (p: THREE.Vector3, q: THREE.Vector3) => (q.x - p.x) * (z - p.z) - (q.z - p.z) * (x - p.x);
      const [d, e, f] = [side(a, b), side(b, c), side(c, a)];
      return (d >= 0 && e >= 0 && f >= 0) || (d <= 0 && e <= 0 && f <= 0);
    });

  it('is open exactly above the water, and closed on the bridges', () => {
    for (let x = -229.3; x < 300; x += 7.1) {
      for (let z = -229.7; z < 350; z += 7.3) {
        // The coping reaches a little over the water.
        const isNearEdge = [...water, ...decks].some(
          (area) =>
            contains({ ...area, width: area.width + 0.2, depth: area.depth + 0.2 }, x, z) &&
            !contains({ ...area, width: area.width - 0.2, depth: area.depth - 0.2 }, x, z),
        );
        if (isNearEdge) continue;
        const isOpen = isIn(water, x, z) && !isIn(decks, x, z);
        if (isCovered(x, z) === isOpen) expect.unreachable(`${x}, ${z}`);
      }
    }
  });

  it('shows walls and bridges where the bird hits them', () => {
    const above = triangles.filter((corners) => corners.some(({ y }) => y !== 0));
    expect(above.length).toBeGreaterThan(1000);
    for (const corners of above) {
      for (const { x, y, z } of corners) {
        const isInside = solids.some(
          (box) =>
            Math.abs(x - box.x) <= box.width / 2 + OVERHANG &&
            Math.abs(z - box.z) <= box.depth / 2 + OVERHANG &&
            y <= box.height + OVERHANG &&
            y >= (box.base ?? -Infinity) - OVERHANG,
        );
        // Railings are thin enough to fly through.
        const isRailing = y >= 0 && y <= RAILING_TOP + 1e-6 && decks.some((deck) => contains({ ...deck, width: deck.width + 0.01, depth: deck.depth + 0.01 }, x, z));
        if (!isInside && !isRailing) expect.unreachable(`${x}, ${y}, ${z}`);
      }
    }
  });
});

describe('the water', () => {
  it('fills the space between the banks and around the piers', () => {
    const view = createRiver(RIVER);
    view.update([], 1);
    const area = (boxes: readonly Building[]) => boxes.reduce((sum, { width, depth }) => sum + width * depth, 0);
    let drawn = 0;
    for (const [a, b, c] of trianglesOf(view.object as THREE.Mesh)) {
      expect(a.y).toBeCloseTo(WATER_LEVEL);
      const up = b.clone().sub(a).cross(c.clone().sub(a)).y / 2;
      expect(up).toBeGreaterThan(0);
      drawn += up;
    }
    expect(drawn).toBeCloseTo(area(water) - area(piers), 0);
  });
});
