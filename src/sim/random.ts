/** Where a repeatable sequence of random numbers has got to. The same seed always gives the same sequence. */
export interface RandomState {
  seed: number;
}

/** The next value in [0, 1). Advances `state` (mulberry32). */
export function nextRandom(state: RandomState): number {
  state.seed = (state.seed + 0x6d2b79f5) >>> 0;
  let bits = state.seed;
  bits = Math.imul(bits ^ (bits >>> 15), bits | 1);
  bits ^= bits + Math.imul(bits ^ (bits >>> 7), bits | 61);
  return ((bits ^ (bits >>> 14)) >>> 0) / 2 ** 32;
}
