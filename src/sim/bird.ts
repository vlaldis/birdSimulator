import type { Building } from './city';
import { stepFlight, type BirdIntent, type BirdState } from './flight';
import { fallDuration, stepFall, stepTakeOff, stepWalk } from './ground';
import { stepLanding } from './landing';

function stepMode(
  bird: BirdState,
  intent: BirdIntent,
  dt: number,
  buildings: readonly Building[],
): BirdState {
  switch (bird.mode) {
    case 'flying':
      return stepFlight(bird, intent, dt, buildings);
    case 'landing':
      return stepLanding(bird, intent, dt, buildings);
    case 'falling':
      return stepFall(bird, dt, buildings);
    case 'walking':
      return stepWalk(bird, intent, dt, buildings);
    case 'takingOff':
      return stepTakeOff(bird, intent, dt, buildings);
  }
}

/** Advances the bird by one step, whatever it is doing. */
export function stepBird(
  bird: BirdState,
  intent: BirdIntent,
  dt: number,
  buildings: readonly Building[],
): BirdState {
  const next = stepMode(bird, intent, dt, buildings);
  if (next.mode !== 'falling' || bird.mode === 'falling') return next;
  return { ...next, landsIn: fallDuration(next, dt, buildings) };
}
