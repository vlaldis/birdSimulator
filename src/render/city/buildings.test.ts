import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CITY_DESIGN } from '../../sim/city-design';
import { createBuildings } from './buildings';

describe('buildings seen from afar', () => {
  it('never draws two overlapping faces of one plane with the same lift', () => {
    const planes = new Map<string, { box: THREE.Box3; lift: number }[]>();
    const { object } = createBuildings(CITY_DESIGN.slice(0, 30), 0);
    object.traverse((part) => {
      if (!(part instanceof THREE.Mesh) || !part.geometry.hasAttribute('lift')) return;
      const geometry = part.geometry as THREE.BufferGeometry;
      const position = geometry.getAttribute('position');
      const normal = geometry.getAttribute('normal');
      const lift = geometry.getAttribute('lift');
      for (let i = 0; i < position.count; i += 4) {
        const box = new THREE.Box3();
        for (let c = 0; c < 4; c++) box.expandByPoint(new THREE.Vector3().fromBufferAttribute(position, i + c));
        const axis = (['x', 'y', 'z'] as const).find((name) => box.max[name] - box.min[name] < 1e-3)!;
        const facing = new THREE.Vector3().fromBufferAttribute(normal, i)[axis] > 0 ? '+' : '-';
        const key = `${facing}${axis} ${box.min[axis].toFixed(2)}`;
        planes.set(key, [...(planes.get(key) ?? []), { box, lift: lift.getX(i) }]);
      }
    });

    const clashes = new Set<string>();
    for (const [key, faces] of planes) {
      faces.forEach((a, i) => {
        for (const b of faces.slice(i + 1)) {
          if (a.lift !== b.lift) continue;
          const size = a.box.clone().intersect(b.box).getSize(new THREE.Vector3());
          // Neighbours may touch. One of the three sizes is that of the plane.
          const overlaps = [size.x, size.y, size.z].filter((length) => length > 2e-3).length === 2;
          if (overlaps && Math.min(size.x, size.y, size.z) >= 0) clashes.add(`${key} lift ${a.lift}: ${size.toArray().map((v) => v.toFixed(2))}`);
        }
      });
    }
    expect(planes.size).toBeGreaterThan(50);
    expect([...clashes].slice(0, 12)).toEqual([]);
  });

  it('does not switch the window bars back and forth at their distance', () => {
    const design = CITY_DESIGN[0]!;
    const { x, z, depth } = design.building;
    const { object, update } = createBuildings([design]);
    const far = object.getObjectsByProperty('type', 'Mesh').find((part) => (part as THREE.Mesh).geometry.hasAttribute('lift')) as THREE.Mesh;
    const drawnAt = (distance: number) => {
      update(new THREE.Vector3(x, 10, z + depth / 2 + distance));
      return far.geometry.drawRange.count;
    };
    const [without, withBars] = [drawnAt(160), drawnAt(140)];
    expect(without).toBeLessThan(withBars);
    expect([drawnAt(153), drawnAt(158), drawnAt(153), drawnAt(149)]).toEqual([withBars, without, without, withBars]);
  });
});
