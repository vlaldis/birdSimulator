import * as THREE from 'three';
import type { Landing, StreetLife } from '../../sim/street-life';
import { createDrops } from './drops';
import { createMarker, type Aim } from './marker';
import { createSplats } from './splats';

export interface PoopView {
  readonly object: THREE.Object3D;
  /** Part of `object`. The splat cam leaves it out. */
  readonly marker: THREE.Object3D;
  /** The marker as it is drawn now. */
  readonly aim: Aim;
  /** Call it after `update`. At 1 the marker cannot be seen, because something else shows the landing. */
  fadeMarker(share: number): void;
  /**
   * `landing` is null while the bird cannot drop anything. `alpha` is the share of a step since the last one. For
   * `tailHeight` see `Drops`.
   */
  update(life: StreetLife, landing: Landing | null, dt: number, alpha?: number, tailHeight?: number): void;
}

const STEP = 1 / 60;

/** Drops, bursts, splats and the ring that shows where the next drop would land: four draw calls. */
export function createPoopView(): PoopView {
  const drops = createDrops();
  const splats = createSplats();
  const marker = createMarker();
  const object = new THREE.Group();
  object.add(drops.object, splats.object, marker.object);
  return {
    object,
    marker: marker.object,
    aim: marker.aim,
    fadeMarker: (share) => marker.fade(share),
    update(life, landing, dt, alpha = 1, tailHeight = 0) {
      drops.update(life, (1 - alpha) * STEP, tailHeight);
      splats.update(life.splats);
      marker.update(landing, dt);
    },
  };
}
