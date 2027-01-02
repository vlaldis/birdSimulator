import type { CreateNameButton } from '../profiles/screen';
import { keepClicks } from './notice';

/**
 * In the top right corner, above the picture of the last hit and beside the score. A narrow window has no room beside
 * the score, so there the name gets a line of its own.
 */
const STYLE = `
  .player-name {
    position: fixed; right: 20px; top: 12px; box-sizing: border-box; height: 38px; max-width: calc(100vw - 330px);
    padding: 0 16px 1px; border: 0; border-radius: 12px; background: rgb(24 38 52 / 78%); color: #fff;
    font: 800 16px/37px system-ui, sans-serif; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    cursor: pointer; touch-action: manipulation; user-select: none;
  }
  .player-name:hover { background: #ffd60a; color: #18263a; }
  @media (max-width: 560px) {
    .player-name { max-width: calc(100vw - 40px); }
    :root { --hud-top: 58px; }
  }
`;

export const createNameButton: CreateNameButton = (container, name, press) => {
  const style = document.createElement('style');
  style.textContent = STYLE;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'player-name';
  button.dataset['testid'] = 'player-name';
  button.textContent = name;
  button.title = `${name}: change player`;
  button.setAttribute('aria-label', button.title);
  // Without the focus, so that Space still takes off instead of pressing it.
  button.tabIndex = -1;
  button.addEventListener('mousedown', (event) => event.preventDefault());
  button.addEventListener('click', press);
  keepClicks(button);
  container.append(style, button);
};
