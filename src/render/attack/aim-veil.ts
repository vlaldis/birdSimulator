import type { Attack } from '../../sim/street-life';

/** Seconds to fade out at the start of a swoop, and back in after it. */
const HIDE_TIME = 0.1;
const SHOW_TIME = 0.3;

/**
 * Hides the aim of the next drop while the bird swoops at somebody, where it would circle the bird and the head.
 * Returns 0 when the aim can be seen and 1 when it is hidden. A beak that snaps without a swoop changes nothing.
 */
export function createAimVeil(): (attack: Readonly<Attack>, dt: number) => number {
  let swooping = false;
  let veil = 0;
  return ({ phase }, dt) => {
    // The peck that ends a swoop belongs to it.
    swooping = phase === 'swoop' || (swooping && phase === 'peck');
    veil = swooping ? Math.min(1, veil + dt / HIDE_TIME) : Math.max(0, veil - dt / SHOW_TIME);
    return veil;
  };
}
