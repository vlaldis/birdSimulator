import type { BirdState } from '../sim/flight';
import type { LookIntent } from '../sim/look';

/** How far the view is turned around the bird, in radians. Yaw 0 is behind the bird, positive turns right. */
export interface LookAngles {
  readonly yaw: number;
  /** Positive looks up, so the camera is lower. */
  readonly pitch: number;
}

const degrees = (value: number) => (value * Math.PI) / 180;

/** Keeps the camera between about 5 and 70 degrees above the bird. */
const MIN_PITCH = degrees(-50);
const MAX_PITCH = degrees(10);

/** How quickly the view follows the input, per second. */
const FOLLOW_RESPONSE = 20;
/** In rad/s. Without this limit a fast flick would take the camera through the bird instead of around it. */
const MAX_TURN_SPEED = 4.5;

/** Seconds without looking after which the view starts back. */
const RETURN_DELAY = 1.5;
/** How quickly it returns, per second. */
const RETURN_RESPONSE = 2.5;
/** Angles below this become exactly 0, where the camera behaves as if the player had never looked around. */
const SETTLED = 0.001;

/** A bird on the ground that moves and turns slower than this, in m/s and rad/s, stands still. */
const STANDING_SPEED = 0.05;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const catchUp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

const isStanding = ({ mode, speed, turnRate }: BirdState) =>
  mode === 'walking' && Math.abs(speed) < STANDING_SPEED && Math.abs(turnRate) < STANDING_SPEED;

/** Turns the player's input into a smooth view angle that returns behind the bird by itself. */
export function createLookAround(): (look: LookIntent, bird: BirdState, dt: number) => LookAngles {
  /** Where the player wants to look. */
  const wanted = { yaw: 0, pitch: 0 };
  /** Where the view is now. Reused, so that looking allocates nothing. */
  const shown = { yaw: 0, pitch: 0 };
  let idle = 0;

  /** Seconds of this frame in which the view returns. */
  function returningTime(look: LookIntent, bird: BirdState, dt: number): number {
    if (look.active) {
      // Taking over a returning view continues from what the player sees.
      if (idle >= RETURN_DELAY) Object.assign(wanted, shown);
      idle = 0;
      return 0;
    }
    if (idle >= RETURN_DELAY) return dt;
    if (!isStanding(bird)) idle += dt;
    return Math.max(0, idle - RETURN_DELAY);
  }

  return (look, bird, dt) => {
    const returning = returningTime(look, bird, dt);

    // More than half a turn ahead, the view would follow the other way round.
    wanted.yaw = clamp(wanted.yaw + look.yaw, shown.yaw - Math.PI, shown.yaw + Math.PI);
    wanted.pitch = clamp(wanted.pitch + look.pitch, MIN_PITCH, MAX_PITCH);
    if (returning > 0) {
      const keep = 1 - catchUp(RETURN_RESPONSE, returning);
      wanted.yaw *= keep;
      wanted.pitch *= keep;
      if (Math.abs(wanted.yaw) < SETTLED) wanted.yaw = 0;
      if (Math.abs(wanted.pitch) < SETTLED) wanted.pitch = 0;
    }

    const share = catchUp(FOLLOW_RESPONSE, dt);
    const furthest = MAX_TURN_SPEED * dt;
    shown.yaw += clamp((wanted.yaw - shown.yaw) * share, -furthest, furthest);
    shown.pitch += clamp((wanted.pitch - shown.pitch) * share, -furthest, furthest);
    if (wanted.yaw === 0 && Math.abs(shown.yaw) < SETTLED) shown.yaw = 0;
    if (wanted.pitch === 0 && Math.abs(shown.pitch) < SETTLED) shown.pitch = 0;

    // Past the front, the same view counts from the other side, so that the return takes the short way.
    const turn = Math.abs(shown.yaw) > Math.PI ? Math.sign(shown.yaw) * 2 * Math.PI : 0;
    shown.yaw -= turn;
    wanted.yaw -= turn;
    return shown;
  };
}
