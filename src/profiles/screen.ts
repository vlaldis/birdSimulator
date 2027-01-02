import type { ProfileEntry, ProfileKey } from './profile';

/**
 * What the player screen (`src/render/profile-screen.ts`) needs. It lives here because `src/render/` may not use
 * `src/input/`. Two things differ from the plan of #36: `readMenu` brings the gamepad, and `problem` explains why the
 * last choice did not work.
 */
export interface ProfileScreenOptions {
  /** The one played last comes first. */
  entries: readonly ProfileEntry[];
  preselected: ProfileKey | null;
  /**
   * The player of the game that is paused; offers "Back to the game", which resolves with this player. Need not be in the
   * list, because there may be no room to store them.
   */
  current: ProfileChoice | null;
  /** Players of the other seats, who cannot be chosen. */
  taken: readonly ProfileKey[];
  /** False when nothing can be stored, and the screen says so. */
  durable: boolean;
  /** Says "on this computer" instead of "in this browser". */
  desktop: boolean;
  /** Shown from the start, for example "Anna is already playing in another window." */
  problem?: string;
  /** Call it once per frame while the screen is open: one action per press of a gamepad. */
  readMenu: () => MenuAction | null;
  /** Rejects with an `Error` whose message can be shown, when the player cannot be deleted. */
  onDelete: (key: ProfileKey) => Promise<void>;
}

export type MenuAction = 'up' | 'down' | 'confirm' | 'back';

/** The player who was chosen. The name of a damaged entry is its key, unless it was typed. */
export interface ProfileChoice {
  key: ProfileKey;
  name: string;
}

/** Opens the screen and removes it again when a player is chosen. */
export type ChooseProfile = (container: HTMLElement, options: ProfileScreenOptions) => Promise<ProfileChoice>;

/** Shows the name in the top right corner. `press` opens the player screen. */
export type CreateNameButton = (container: HTMLElement, name: string, press: () => void) => void;
