import type { Building } from './city';
import { stepFlight, type BirdState, type PlayerIntent } from './flight';
import { stepFall, stepTakeOff, stepWalk } from './ground';

/** Advances the bird by one step, whatever it is doing. */
export function stepBird(
  bird: BirdState,
  intent: PlayerIntent,
  dt: number,
  buildings: readonly Building[],
): BirdState {
  switch (bird.mode) {
    case 'flying':
      return stepFlight(bird, intent, dt, buildings);
    case 'falling':
      return stepFall(bird, dt, buildings);
    case 'walking':
      return stepWalk(bird, intent, dt, buildings);
    case 'takingOff':
      return stepTakeOff(bird, dt, buildings);
  }
}
