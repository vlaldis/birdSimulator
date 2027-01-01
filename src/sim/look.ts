/** How far the player turned the view around the bird since the last read, in radians. Never affects the flight. */
export interface LookIntent {
  /** Positive turns the view right. */
  yaw: number;
  /** Positive turns the view up, so the camera sinks. */
  pitch: number;
  /** The button is held, the stick is deflected, or the view moved since the last read. */
  active: boolean;
}
