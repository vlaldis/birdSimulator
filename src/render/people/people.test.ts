import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PECK_SAFE_TIME } from '../../sim/attack';
import { CITY } from '../../sim/city';
import { createPeople, stepPeople } from '../../sim/people';
import type { Person, StreetLife } from '../../sim/street-life';
import { createWalkGraph } from '../../sim/streets';
import { createPlayer } from '../../sim/world';
import { createFarPerson, createNearPerson, JOINT } from './geometry';
import { solidityOf } from './in-the-way';
import { createPeopleView, FADE_END, FADE_START, NEAR_DISTANCE, sizeAt, strideAt } from './people';
import { drawnHeadHeight, seatedShare, sincePeck } from './seated';

const graph = createWalkGraph(CITY);

function createLife(count: number): StreetLife {
  const random = { seed: 5 };
  const people = createPeople(graph, count, random);
  return { random, people, drops: [], splats: [], ripples: [], nextId: 0 };
}

const placed = (x: number, z: number): Person => {
  const person = createLife(1).people[0]!;
  return Object.assign(person, { x, z, previousX: x, previousZ: z });
};

/** How many people the view draws in each version, seen from the origin towards -Z, and how many cast shadows. */
function drawn(people: Person[]): { near: number; far: number; shadows: number } {
  const view = createPeopleView();
  const camera = new THREE.PerspectiveCamera(65, 16 / 9, 0.03, 600);
  camera.position.y = 1;
  view.update(people, camera, 1, 0);
  const meshes = view.object.children as THREE.Mesh<THREE.InstancedBufferGeometry>[];
  const count = () => meshes.map(({ geometry }) => geometry.instanceCount) as [number, number];
  const [near, far] = count();
  // As the renderer does around the shadow pass.
  const call = (hook: 'onBeforeShadow' | 'onAfterShadow') => meshes.forEach((mesh) => (mesh[hook] as () => void)());
  call('onBeforeShadow');
  const shadows = count()[0] + count()[1];
  call('onAfterShadow');
  expect(count()).toEqual([near, far]);
  return { near, far, shadows };
}

describe('models of people', () => {
  it('stay within their triangles', () => {
    const triangles = (geometry: THREE.BufferGeometry) => geometry.getAttribute('position').count / 3;
    expect(triangles(createNearPerson())).toBeLessThanOrEqual(700);
    expect(triangles(createFarPerson())).toBeLessThanOrEqual(120);
  });

  it('have all joints in both versions', () => {
    for (const geometry of [createNearPerson(), createFarPerson()]) {
      const part = geometry.getAttribute('part');
      const joints = new Set(Array.from({ length: part.count }, (_, i) => part.getX(i)));
      expect([...joints].sort((a, b) => a - b)).toEqual(Object.values(JOINT).flat().sort((a, b) => a - b));
    }
  });
});

describe('people in front of the bird', () => {
  /** A walking bird at the origin, seen from behind like in the game. */
  const bird = new THREE.Vector3(0, 0.07, 0);
  const camera = new THREE.PerspectiveCamera(65, 16 / 9, 0.03, 600);
  camera.position.set(0, 0.23, 0.62);

  /** As the shader gets it. */
  function solidity(x: number, z: number, clear?: THREE.Vector3): number {
    const view = createPeopleView();
    view.update([placed(x, z)], camera, 1, 0, clear);
    const near = (view.object.children[0] as THREE.Mesh).geometry as THREE.InstancedBufferGeometry;
    expect(near.instanceCount).toBe(1);
    return near.getAttribute('form').getW(0);
  }

  it('dissolve between the camera and the bird and at the camera', () => {
    expect(solidity(0, 0.3, bird)).toBe(0);
    expect(solidity(0.2, 0.4, bird)).toBe(0);
    expect(solidity(0, 0.62, bird)).toBe(0);
    expect(solidity(-0.2, 0.8, bird)).toBe(0);
  });

  it('are solid beside and beyond the bird, and in a view without the bird', () => {
    expect(solidity(0.7, 0, bird)).toBe(1);
    expect(solidity(-0.7, 0.4, bird)).toBe(1);
    expect(solidity(0, -0.3, bird)).toBe(1);
    expect(solidity(0, -5, bird)).toBe(1);
    expect(solidity(0, 0.3)).toBe(1);
  });

  it('are solid below a line of sight above their heads', () => {
    const high = (y: number) => solidityOf(0, 0, 1.7, new THREE.Vector3(0, y + 0.45, 1.3), new THREE.Vector3(0, y, 0));
    expect(high(1.5)).toBe(0);
    expect(high(2.4)).toBe(1);
    // Straight from above, such as the next landing of a drop.
    expect(solidityOf(0, 0, 1.7, new THREE.Vector3(0, 20.5, 0), new THREE.Vector3(0, 20, 0))).toBe(1);
  });

  it('change little by little from any side and height', () => {
    const eye = new THREE.Vector3();
    const place = new THREE.Vector3();
    const step = 0.01;
    for (const [above, behind] of [[0.16, 0.62], [0.45, 1.3], [0.5, 0.02], [-0.3, 1], [0, 1.3]] as const) {
      for (const y of [0.07, 1, 1.6, 2]) {
        place.set(0, y, 0);
        eye.set(0, y + above, behind);
        // One check for each view, because thousands of them are slow.
        let largest = 0;
        for (let x = -1; x <= 1; x += 0.1) {
          for (let along = -2; along < 2; along += step) {
            largest = Math.max(
              largest,
              Math.abs(solidityOf(x, along + step, 1.7, eye, place) - solidityOf(x, along, 1.7, eye, place)),
              Math.abs(solidityOf(along + step, x, 1.7, eye, place) - solidityOf(along, x, 1.7, eye, place)),
            );
          }
        }
        expect(largest, `camera ${above} m above and ${behind} m behind a bird at ${y} m`).toBeLessThan(0.1);
        expect(largest).toBeGreaterThan(0);
      }
    }
  });
});

describe('view of people', () => {
  it('draws close people in detail and leaves out those behind the fade', () => {
    expect(drawn([placed(0, -NEAR_DISTANCE + 1)])).toEqual({ near: 1, far: 0, shadows: 1 });
    expect(drawn([placed(0, -NEAR_DISTANCE - 1)])).toEqual({ near: 0, far: 1, shadows: 1 });
    expect(drawn([placed(0, -FADE_END + 1)])).toEqual({ near: 0, far: 1, shadows: 1 });
    expect(drawn([placed(0, -FADE_END - 1)])).toEqual({ near: 0, far: 0, shadows: 0 });
  });

  it('leaves out distant people behind the camera, but keeps the shadows of close ones', () => {
    expect(drawn([placed(0, 100)])).toEqual({ near: 0, far: 0, shadows: 0 });
    expect(drawn([placed(0, 40), placed(0, 10), placed(0, -40)])).toEqual({ near: 0, far: 1, shadows: 3 });
  });

  it('shrinks people only where they are tiny', () => {
    expect(sizeAt(FADE_START)).toBe(1);
    expect(sizeAt((FADE_START + FADE_END) / 2)).toBeCloseTo(0.5);
    expect(sizeAt(FADE_END)).toBe(0);
  });
});

describe('clock of people on benches', () => {
  it('only runs by the time of the pictures, so that they go on after a pause where they stopped', () => {
    const view = createPeopleView();
    const camera = new THREE.PerspectiveCamera();
    const clocks = (view.object.children as THREE.Mesh[]).flatMap(({ material, customDepthMaterial }) =>
      [material as THREE.Material, customDepthMaterial!].map((each) => {
        const shader = { ...(each.type === 'MeshDepthMaterial' ? THREE.ShaderLib.depth : THREE.ShaderLib.lambert), uniforms: {} };
        each.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, null!);
        return (shader.uniforms as Record<string, THREE.IUniform<number>>)['clock']!;
      }),
    );
    const after = (dt: number) => {
      view.update([], camera, 1, dt);
      return clocks.map(({ value }) => value);
    };
    expect(after(0)).toEqual([0, 0, 0, 0]);
    expect(after(0.5)).toEqual([0.5, 0.5, 0.5, 0.5]);
    expect(after(0)).toEqual([0.5, 0.5, 0.5, 0.5]);
    expect(after(0.25)).toEqual([0.75, 0.75, 0.75, 0.75]);
  });
});

describe('sincePeck', () => {
  const sincePeckOf = (changes: Partial<Person>) => sincePeck({ ...placed(0, 0), ...changes });

  it('goes on without a jump when a startled person is hit by a drop', () => {
    const before = sincePeckOf({ reaction: 'startled', reactionAge: 1.2, peckSafeFor: PECK_SAFE_TIME - 1.2 });
    expect(before).toBe(1.2);
    expect(sincePeckOf({ reaction: 'outraged', reactionAge: 0, peckSafeFor: PECK_SAFE_TIME - 1.2 })).toBeCloseTo(before);
  });

  it('is over for everybody else', () => {
    expect(sincePeckOf({})).toBe(-1);
    expect(sincePeckOf({ reaction: 'outraged' })).toBe(-1);
    expect(sincePeckOf({ peckSafeFor: 9 })).toBe(-1);
  });
});

describe('somebody on a bench', () => {
  const sitter = (changes: Partial<Person> = {}): Person => ({ ...placed(0, 0), seat: 3, height: 1.8, ...changes });
  const share = (changes: Partial<Person>) => seatedShare(sitter(changes));

  it('sits until something happens, unlike a walker', () => {
    expect(share({})).toBe(1);
    expect(seatedShare(placed(0, 0))).toBe(0);
  });

  it('jumps up at once and sits down again without a jump in the picture', () => {
    for (const reaction of ['outraged', 'startled'] as const) {
      let previous = 1;
      let lowest = 1;
      for (let reactionAge = 0; reactionAge < 3; reactionAge += 1 / 60) {
        const now = share({ reaction, reactionAge });
        expect(Math.abs(now - previous)).toBeLessThan(0.15);
        previous = now;
        lowest = Math.min(lowest, now);
      }
      expect(share({ reaction, reactionAge: 0.2 })).toBe(0);
      expect(lowest).toBe(0);
      expect(previous).toBeCloseTo(1, 1);
    }
  });

  it('stays on their feet when a drop hits them while they are startled', () => {
    for (const fright of [0.5, 1.5, 2.7]) {
      let previous = share({ reaction: 'startled', reactionAge: fright });
      for (let reactionAge = 0; reactionAge < 1; reactionAge += 1 / 60) {
        const now = share({ reaction: 'outraged', reactionAge, peckSafeFor: PECK_SAFE_TIME - fright - reactionAge });
        expect(now - previous).toBeLessThan(0.1);
        expect(previous - now).toBeLessThan(0.15);
        previous = now;
      }
      expect(previous).toBe(0);
    }
  });

  it('is lower than on their feet', () => {
    expect(drawnHeadHeight(sitter(), 0)).toBe(1.8);
    expect(drawnHeadHeight(sitter(), 1)).toBeCloseTo(1.465);
  });
});

describe('strideAt', () => {
  it('goes back to the legs of the previous step, as long as the simulation strides by the same length', () => {
    const life = createLife(40);
    const before = life.people.map(({ stride }) => stride);
    let compared = 0;
    stepPeople(life, graph, [createPlayer()], 1 / 60);
    life.people.forEach((person, i) => {
      const pushed = Math.hypot(person.x - person.previousX, person.z - person.previousZ) * 60 - person.speed;
      if (Math.abs(pushed) > 1e-6) return;
      compared++;
      const difference = strideAt(person, 0) - before[i]!;
      expect(Math.sin(difference / 2)).toBeCloseTo(0, 6);
      expect(strideAt(person, 1)).toBe(person.stride);
    });
    expect(compared).toBeGreaterThan(20);
  });
});
