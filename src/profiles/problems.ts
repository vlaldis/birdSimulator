/** Why a player cannot be opened, deleted or stored. */

export const alreadyPlaying = (name: string) => `${name} is already playing in another window.`;

/** The desktop window has no page that its player could reload. */
export const newerText = (desktop: boolean) =>
  desktop ? 'Update the game to open this player.' : 'Reload the page to get the newer version.';

/** Nobody can type this name, so nothing could be stored for the player. */
export const IMPOSSIBLE_NAME = 'This player is damaged and cannot be opened, only deleted.';

export const unreadableText = (desktop: boolean) =>
  `The stored players could not be read. ${desktop ? 'Start the game again' : 'Reload the page'} to try once more.`;

export const notDeleted = (name: string) => `${name} could not be deleted.`;

// Without the name, which could make the note reach the hint in a low window.
export const NO_ROOM = 'There is no room to store your results. They will be gone when you close the game.';
export const NEWER_MEANWHILE = 'A newer version of the game is using this player. The results of this game are not stored.';
