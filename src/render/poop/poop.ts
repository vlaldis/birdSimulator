import * as THREE from 'three';
import type { Landing, StreetLife } from '../../sim/street-life';
import { createDrops } from './drops';
import { createMarker } from './marker';
import { createSplats } from './splats';

export interface PoopView {
  readonly object: THREE.Object3D;
  /** Part of `object`. The splat cam leaves it out. */
  readonly marker: THREE.Object3D;
  /** `landing` is null while the bird cannot drop anything. `alpha` is the share of a step since the last one. */
  update(life: StreetLife, landing: Landing | null, dt: number, alpha?: number): void;
}

const STEP = 1 / 60;

/** Drops, bursts, splats and the ring that shows where the next drop would land: three draw calls. */
export function createPoopView(): PoopView {
  const drops = createDrops();
  const splats = createSplats();
  const marker = createMarker();
  const object = new THREE.Group();
  object.add(drops.object, splats.object, marker.object);
  return {
    object,
    marker: marker.object,
    update(life, landing, dt, alpha = 1) {
      drops.update(life, (1 - alpha) * STEP);
      splats.update(life.splats);
      marker.update(landing, dt);
    },
  };
}
