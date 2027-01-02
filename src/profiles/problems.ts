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

export const noRoom = (name: string) =>
  `There is no room to store the results of ${name}. They will be gone when you close the game.`;

export const newerMeanwhile = (name: string) =>
  `A newer version of the game has opened ${name} in another window. The results of this game are not stored.`;
