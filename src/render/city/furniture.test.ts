import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Furniture, FurnitureKind } from '../../sim/furniture';
import { FURNITURE } from '../../sim/solids';
import { createFurniture, SWITCH, VANISH } from './furniture';
import { createFurnitureModel, CROWN_BOTTOM, MODELS } from './furniture-models';

const KINDS = Object.keys(MODELS) as FurnitureKind[];
/** Parts may stick out this far from what the bird collides with. The rest is for rounding. */
const OVERHANG = 0.06 + 1e-6;

const boundsOf = (mesh: { build(): THREE.BufferGeometry }) => {
  const geometry = mesh.build();
  geometry.computeBoundingBox();
  return geometry.boundingBox!;
};
const trianglesOf = ({ object }: { object: THREE.Object3D }) => (object as THREE.Mesh).geometry.drawRange.count / 3;

describe('the models of the furniture', () => {
  for (const kind of KINDS) {
    const { box } = FURNITURE.find((thing) => thing.kind === kind)!;
    const long = Math.max(box.width, box.depth) / 2;
    const short = Math.min(box.width, box.depth) / 2;

    it(`fill the box of a ${kind} that the bird collides with`, () => {
      for (let model = 0; model < MODELS[kind]; model++) {
        for (const detail of ['near', 'far'] as const) {
          const { min, max } = boundsOf(createFurnitureModel(kind, model, detail).solid);
          expect(Math.max(-min.x, max.x)).toBeLessThanOrEqual(long + OVERHANG);
          expect(Math.max(-min.z, max.z)).toBeLessThanOrEqual(short + OVERHANG);
          expect(Math.abs(min.y)).toBeLessThan(1e-6);
          // Only the thin backrest of a bench is higher, and the bird flies through that.
          if (kind === 'bench') expect(max.y).toBeCloseTo(0.9);
          else expect(max.y).toBeCloseTo(box.height);
        }
      }
    });

    it(`are simpler for a distant ${kind}`, () => {
      const count = (model: number, detail: 'near' | 'far') => {
        const { solid, foliage } = createFurnitureModel(kind, model, detail);
        return solid.build().getIndex()!.count + foliage.build().getIndex()!.count;
      };
      for (let model = 0; model < MODELS[kind]; model++) expect(count(model, 'far')).toBeLessThan(count(model, 'near') * 0.7);
    });
  }

  it('let crowns hide the top of the trunk but not the splat cam', () => {
    for (let model = 0; model < MODELS.tree; model++) {
      for (const detail of ['near', 'far'] as const) {
        const { solid, foliage } = createFurnitureModel('tree', model, detail);
        const crown = boundsOf(foliage);
        expect(crown.min.y).toBeGreaterThanOrEqual(CROWN_BOTTOM - 0.01);
        expect(crown.min.y).toBeLessThan(boundsOf(solid).max.y);
      }
    }
  });
});

describe('the furniture in a picture', () => {
  const place = (kind: FurnitureKind, z: number): Furniture => {
    const { box, variant } = FURNITURE.find((thing) => thing.kind === kind)!;
    return { kind, box: { ...box, x: 0, z }, yaw: 0, variant };
  };
  /** The camera is at the origin and looks along -Z. */
  const camera = new THREE.PerspectiveCamera(65, 16 / 9, 0.03, 600);
  camera.position.y = 2;
  const draw = (...things: Furniture[]) => {
    const view = createFurniture(things);
    view.update(camera, camera.position, 0);
    const mesh = view.object as THREE.Mesh;
    const inPicture = trianglesOf(view);
    const shadow = (pass: 'onBeforeShadow' | 'onAfterShadow') => {
      (mesh[pass] as () => void)();
      return trianglesOf(view);
    };
    return { inPicture, inShadow: shadow('onBeforeShadow'), afterwards: shadow('onAfterShadow') };
  };

  it('is detailed near the camera and simple far from it', () => {
    const near = draw(place('tree', -15)).inPicture;
    const far = draw(place('tree', -SWITCH[1] - 30)).inPicture;
    expect(far).toBeGreaterThan(0);
    expect(far).toBeLessThan(near);
    // Both while one dissolves into the other.
    expect(draw(place('tree', -(SWITCH[0] + SWITCH[1]) / 2)).inPicture).toBe(near + far);
  });

  it('leaves out what is too small to see, but never a tree', () => {
    for (const kind of KINDS) {
      const { inPicture } = draw(place(kind, -(VANISH[kind]?.[1] ?? 300) - 5));
      if (kind === 'tree') expect(inPicture).toBeGreaterThan(0);
      else expect(inPicture).toBe(0);
    }
  });

  it('keeps the shadow of things just outside it', () => {
    const { inPicture, inShadow, afterwards } = draw(place('tree', 10));
    expect(inPicture).toBe(0);
    expect(inShadow).toBeGreaterThan(0);
    expect(afterwards).toBe(0);
  });

  it('draws everything again after the shadows', () => {
    const { inPicture, inShadow, afterwards } = draw(place('tree', -200), place('bench', -10), place('bin', 12));
    expect(afterwards).toBe(inPicture);
    expect(inShadow).not.toBe(inPicture);
  });
});
