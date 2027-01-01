import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BIRD_RADIUS, MAX_TURN_RATE, STAND_HEIGHT, type BirdMode } from '../../sim/flight';
import { PECK_DURATION } from '../../sim/attack';
import { createBird } from './model';
import { createClock, createPose, poseBird, type BirdMotion } from './pose';
import { NANDAY } from './species';
import type { Strike } from './strike';

const LEVEL: BirdMotion = { mode: 'flying', pitch: 0, speed: 14, turnRate: 0, landsIn: 0 };

const boundsOf = (object: THREE.Object3D) => new THREE.Box3().setFromPoints(vertices(object));

function meshesOf(object: THREE.Object3D): THREE.Mesh<THREE.BufferGeometry>[] {
  const meshes: THREE.Mesh<THREE.BufferGeometry>[] = [];
  object.traverse((node) => {
    if (node instanceof THREE.Mesh) meshes.push(node as THREE.Mesh<THREE.BufferGeometry>);
  });
  return meshes;
}

/** World positions of all vertices in the current pose, as Three.js computes them. Slow. */
function allVertices(object: THREE.Object3D): THREE.Vector3[] {
  object.updateMatrixWorld(true);
  return meshesOf(object).flatMap((mesh) => {
    const position = mesh.geometry.getAttribute('position');
    return Array.from({ length: position.count }, (_, i) =>
      mesh.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(mesh.matrixWorld),
    );
  });
}

/** The different points of a mesh, each with the one bone that moves it. Neighbouring facets repeat their corners. */
const distinctPoints = new WeakMap<THREE.BufferGeometry, { point: THREE.Vector3; bone: number }[]>();

function pointsOf(geometry: THREE.BufferGeometry) {
  let points = distinctPoints.get(geometry);
  if (points) return points;
  const position = geometry.getAttribute('position');
  const bones = geometry.getAttribute('skinIndex');
  const weights = geometry.getAttribute('skinWeight');
  const found = new Map<string, { point: THREE.Vector3; bone: number }>();
  for (let i = 0; i < position.count; i++) {
    if (weights.getX(i) !== 1) throw new Error('More than one bone moves a vertex');
    const point = new THREE.Vector3().fromBufferAttribute(position, i);
    const bone = bones.getX(i);
    found.set(`${bone} ${point.toArray()}`, { point, bone });
  }
  points = [...found.values()];
  distinctPoints.set(geometry, points);
  return points;
}

/** World positions of all different vertices in the current pose, always in the same order. */
function vertices(object: THREE.Object3D): THREE.Vector3[] {
  object.updateMatrixWorld(true);
  return meshesOf(object).flatMap((mesh) => {
    const { skeleton, bindMatrix, bindMatrixInverse, matrixWorld } = mesh as unknown as THREE.SkinnedMesh;
    const matrices = skeleton.bones.map((bone, i) =>
      matrixWorld.clone().multiply(bindMatrixInverse).multiply(bone.matrixWorld).multiply(skeleton.boneInverses[i]!).multiply(bindMatrix),
    );
    return pointsOf(mesh.geometry).map(({ point, bone }) => point.clone().applyMatrix4(matrices[bone]!));
  });
}

describe('createBird', () => {
  it('is measured at the points that Three.js draws', () => {
    const bird = createBird(NANDAY);
    for (const mode of ['flying', 'walking', 'takingOff'] as const) {
      for (let i = 0; i < 20; i++) bird.update({ ...LEVEL, mode, turnRate: 1 }, 1 / 60);
      const text = (points: THREE.Vector3[]) => new Set(points.map((point) => point.toArray().map((value) => value.toFixed(5)).join()));
      const drawn = text(allVertices(bird.object));
      const measured = text(vertices(bird.object));
      // Rounding can tell two equal points apart, so compare with a little tolerance.
      const missing = (a: Set<string>, b: Set<string>) => [...a].filter((point) => !b.has(point)).length / a.size;
      expect(missing(drawn, measured)).toBeLessThan(0.01);
      expect(missing(measured, drawn)).toBeLessThan(0.01);
    }
  });

  // A new bird has its wings spread flat.
  const box = boundsOf(createBird(NANDAY).object);

  it('has the real size of a nanday', () => {
    expect(box.max.z - box.min.z).toBeCloseTo(0.3, 3);
    expect(Math.abs(box.max.x - box.min.x - 0.4)).toBeLessThan(0.005);
  });

  it('is symmetric and faces -Z, with the long tail behind', () => {
    expect(box.max.x).toBeCloseTo(-box.min.x, 5);
    expect(box.max.z).toBeGreaterThan(-box.min.z * 1.3);
  });

  it('lowers the right wing and swings the tail right in a right turn', () => {
    const bird = createBird(NANDAY);
    bird.applyPose(poseBird(createClock(), { ...LEVEL, pitch: -0.4, turnRate: 1.5 }, createPose()));
    const points = vertices(bird.object);
    const rightTip = points.reduce((a, b) => (b.x > a.x ? b : a));
    const leftTip = points.reduce((a, b) => (b.x < a.x ? b : a));
    const tailTip = points.reduce((a, b) => (b.z > a.z ? b : a));
    expect(rightTip.y).toBeLessThan(leftTip.y - 0.08);
    expect(tailTip.x).toBeGreaterThan(0.015);
  });

  it('flaps as time passes', () => {
    const bird = createBird(NANDAY);
    const climb = { ...LEVEL, pitch: 0.75 };
    const wingTip = () => vertices(bird.object).reduce((a, b) => (b.x > a.x ? b : a)).y;
    bird.update(climb, 0);
    const up = wingTip();
    bird.update(climb, 0.05);
    expect(wingTip()).toBeLessThan(up - 0.1);
  });

  it('stands and walks with its feet on the ground and everything else above it', () => {
    const bird = createBird(NANDAY);
    for (let i = 0; i < 50; i++) bird.update({ mode: 'falling', pitch: 0, speed: 0, turnRate: 0, landsIn: 0 }, 1 / 60);
    for (const [speed, turnRate] of [[0, 0], [1, 0], [-0.4, 0], [0, 2.5], [1, -2.5]] as const) {
      for (let i = 0; i < 240; i++) {
        bird.update({ mode: 'walking', pitch: 0, speed, turnRate, landsIn: 0 }, 1 / 60);
        // Includes the landing: the squash and the wings that are still folding.
        const lowest = vertices(bird.object).reduce((least, { y }) => Math.min(least, y), Infinity);
        expect(lowest).toBeCloseTo(-STAND_HEIGHT, 4);
      }
      // Only the feet touch the ground.
      const low = vertices(bird.object).filter(({ y }) => y < -STAND_HEIGHT + 0.006);
      for (const { z } of low) expect(Math.abs(z)).toBeLessThan(0.07);
    }
  });

  it('stays inside its collision sphere below, so that the bounce does not dip into a roof', () => {
    for (const pitch of [-0.2, -0.1, 0, 0.15, 0.3, 0.75]) {
      for (const turnRate of [0, MAX_TURN_RATE / 2, MAX_TURN_RATE, -MAX_TURN_RATE]) {
        const bird = createBird(NANDAY);
        let lowest = Infinity;
        for (let i = 0; i < 300; i++) {
          bird.update({ ...LEVEL, pitch, turnRate }, 1 / 60);
          lowest = Math.min(lowest, boundsOf(bird.object).min.y);
        }
        expect(lowest, `pitch ${pitch}, turn rate ${turnRate}`).toBeGreaterThan(-BIRD_RADIUS);
      }
    }
  }, 20_000);

  it('stays inside the sphere that decides whether it is drawn, also when a species bounces more', () => {
    for (const bounciness of [0, 1, 1.5]) {
      const bird = createBird({ ...NANDAY, bounciness });
      const sphere = (meshesOf(bird.object)[0] as THREE.SkinnedMesh).boundingSphere!;
      for (const [pitch, turnRate] of [[0, 0], [0.75, 0], [-0.7, 0], [0, MAX_TURN_RATE]] as const) {
        for (let i = 0; i < 150; i++) {
          bird.update({ ...LEVEL, pitch, turnRate }, 1 / 60);
          const furthest = vertices(bird.object).reduce((most, point) => Math.max(most, point.length()), 0);
          expect(furthest).toBeLessThan(sphere.radius);
        }
      }
    }
  }, 20_000);

  it('attacks without a jump and stays inside the sphere that decides whether it is drawn', () => {
    const motions: BirdMotion[] = [{ ...LEVEL, pitch: -0.4 }, LEVEL, { ...LEVEL, mode: 'landing', speed: 4 }, { ...LEVEL, mode: 'walking', speed: 0 }];
    for (const motion of motions) {
      const bird = createBird({ ...NANDAY, bounciness: 0 });
      const { radius } = (meshesOf(bird.object)[0] as THREE.SkinnedMesh).boundingSphere!;
      for (let i = 0; i < 180; i++) bird.update(motion, 1 / 60);
      const strike: Strike = { phase: 'swoop', age: 0, angle: 0, reach: 0.3 };
      let before = vertices(bird.object);
      let fastest = 0;
      let furthest = 0;
      for (let i = 0; i < 150; i++) {
        const age = i / 240;
        if (motion.mode === 'walking') strike.phase = age < PECK_DURATION ? 'peck' : 'idle';
        else strike.phase = age < 0.2 ? 'swoop' : age < 0.2 + PECK_DURATION ? 'peck' : 'idle';
        strike.age = strike.phase === 'peck' && motion.mode !== 'walking' ? age - 0.2 : age;
        bird.update(motion, 1 / 240, strike);
        const now = vertices(bird.object);
        now.forEach((point, k) => {
          fastest = Math.max(fastest, point.distanceTo(before[k]!));
          furthest = Math.max(furthest, point.length());
        });
        before = now;
      }
      // The tips of flapping wings move as quickly.
      expect(fastest, motion.mode).toBeLessThan(0.055);
      expect(furthest, motion.mode).toBeLessThan(radius);
    }
  }, 20_000);

  it('leaves flight without a jump at any moment of a bounce', () => {
    for (const mode of ['landing', 'falling', 'walking', 'takingOff'] as const) {
      for (let frames = 120; frames < 180; frames += 4) {
        const bird = createBird(NANDAY);
        for (let i = 0; i < frames; i++) bird.update(LEVEL, 1 / 60);
        let before = vertices(bird.object);
        // A roof is touched about a tenth of a second before the landing.
        for (let i = 0; i < 2; i++) {
          bird.update({ ...LEVEL, mode, speed: 0, landsIn: mode === 'falling' ? 0.1 - i / 240 : 0 }, 1 / 240);
          const now = vertices(bird.object);
          const furthest = now.reduce((most, point, k) => Math.max(most, point.distanceTo(before[k]!)), 0);
          expect(furthest, `${mode} after ${frames}`).toBeLessThan(mode === 'walking' ? 0.06 : 0.02);
          before = now;
        }
      }
    }
  });

  it('changes its pose without a jump when the mode changes', () => {
    const modes: BirdMode[] = ['flying', 'falling', 'walking', 'takingOff', 'flying', 'landing', 'flying', 'landing', 'walking', 'takingOff', 'flying', 'falling'];
    const bird = createBird(NANDAY);
    let before: THREE.Vector3[] | undefined;
    for (const mode of modes) {
      let furthest = 0;
      const changed = before !== undefined;
      for (let i = 0; i < 100; i++) {
        // Short enough for a stumble; a somersault starts at full speed.
        const landsIn = mode === 'falling' ? Math.max(0, 72 - i) / 240 : 0;
        bird.update({ mode, pitch: 0, speed: mode === 'flying' ? 14 : 0, turnRate: 0, landsIn }, 1 / 240);
        const now = vertices(bird.object);
        // Only around a change; the flapping itself moves the wing tips quickly.
        if (before && i < 2 && changed) now.forEach((point, k) => (furthest = Math.max(furthest, point.distanceTo(before![k]!))));
        before = now;
      }
      // At the landing the feet come down at once.
      expect(furthest).toBeLessThan(mode === 'walking' ? 0.025 : 0.006);
    }
  });

  it('lands without a jump and bounces above the ground, whatever the height of the fall', () => {
    const bird = createBird(NANDAY);
    const motion: BirdMotion = { mode: 'flying', pitch: 0, speed: 14, turnRate: 0, landsIn: 0 };
    for (const steps of [6, 18, 20, 24, 30, 48, 81, 108, 150]) {
      bird.update({ ...motion, mode: 'flying' }, 1);
      for (let left = steps; left > 0; left--) bird.update({ ...motion, mode: 'falling', speed: 0, landsIn: left / 60 }, 1 / 60);
      const before = vertices(bird.object);
      let highest = 0;
      for (let i = 0; i < 60; i++) {
        bird.update({ ...motion, mode: 'walking', speed: 0 }, 1 / 60);
        const now = vertices(bird.object);
        if (i === 0) now.forEach((point, k) => expect(point.distanceTo(before[k]!)).toBeLessThan(0.03));
        const lowest = now.reduce((least, { y }) => Math.min(least, y), Infinity);
        expect(lowest).toBeGreaterThan(-STAND_HEIGHT - 1e-4);
        highest = Math.max(highest, lowest + STAND_HEIGHT);
      }
      // Lower after a stumble.
      expect(highest).toBeGreaterThan(steps < 20 ? 0.01 : 0.025);
      expect(highest).toBeLessThan(steps < 20 ? 0.025 : 0.08);
    }
  });

  it('stays cheap to draw', () => {
    const { object } = createBird(NANDAY);
    expect(meshesOf(object).length).toBe(1);
    expect(allVertices(object).length / 3).toBeLessThan(1500);
  });
});
