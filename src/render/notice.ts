const BUTTON_STYLE = `
  padding: 8px 16px 9px; border: 0; border-radius: 10px; background: #ffd60a; color: #18263a;
  font: 800 15px/1.2 system-ui, sans-serif; cursor: pointer; touch-action: manipulation;
`;
/** Over everything, including the title. */
const MESSAGE_STYLE = `
  position: fixed; inset: 0; z-index: 2; box-sizing: border-box; padding: 20px; overflow: auto;
  display: grid; place-items: center; background: linear-gradient(#3f8fdc, #8fcaf0 45%, #f1e2c8 80%);
`;
const CARD_STYLE = `
  box-sizing: border-box; max-width: 460px; padding: 22px 26px 24px; border-radius: 18px;
  display: grid; justify-items: center; gap: 18px; background: rgb(24 38 52 / 88%); color: #fff;
  font: 600 18px/1.5 system-ui, sans-serif; text-align: center;
`;
/** Below the score. Narrow enough to leave the bird in the middle free; the title covers it at the start. */
const NOTES_STYLE = `
  position: fixed; left: 20px; top: calc(var(--hud-top, 20px) + var(--hud-height, 54px) + 18px); width: min(270px, 100vw - 40px); pointer-events: none;
`;
const NOTE_STYLE = `
  box-sizing: border-box; padding: 12px 14px 14px; border-radius: 14px; justify-items: start; gap: 10px; background: rgb(24 38 52 / 88%); color: #fff;
  font: 600 14px/1.4 system-ui, sans-serif; pointer-events: auto; user-select: none;
`;

/** A click in the game captures the mouse, but not one on a notice. */
export function keepClicks(element: HTMLElement): void {
  for (const type of ['click', 'mousedown']) element.addEventListener(type, (event) => event.stopPropagation());
}

function createText(text: string): HTMLElement {
  const element = document.createElement('span');
  element.textContent = text;
  return element;
}

function createButton(label: string, press: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.style.cssText = BUTTON_STYLE;
  button.addEventListener('click', press);
  return button;
}

/**
 * Covers the whole page, for when there is nothing to play. Returns what takes it away. Meanwhile the button has the
 * focus, so that typing does not go to a field behind the message.
 */
export function showMessage(container: HTMLElement, text: string, button?: { label: string; press: () => void }): () => void {
  const message = document.createElement('div');
  message.dataset['testid'] = 'message';
  message.setAttribute('role', 'alert');
  message.style.cssText = MESSAGE_STYLE;
  const card = document.createElement('div');
  card.style.cssText = CARD_STYLE;
  card.append(createText(text));
  const focused = document.activeElement as HTMLElement | null;
  const pressable = button && createButton(button.label, button.press);
  if (pressable) card.append(pressable);
  message.append(card);
  keepClicks(message);
  container.append(message);
  pressable?.focus();
  return () => {
    message.remove();
    if (pressable) focused?.focus();
  };
}

/**
 * Shows notes beside the game, which goes on. The returned function adds one and returns what takes it away. Only the
 * oldest one is visible, because two would cover the bird on a small screen.
 */
export function createNotes(container: HTMLElement): (text: string, close: string) => () => void {
  const list = document.createElement('div');
  list.style.cssText = NOTES_STYLE;
  container.append(list);
  const showFirst = () => {
    for (const note of list.children) (note as HTMLElement).style.display = note === list.firstChild ? 'grid' : 'none';
  };
  return (text, close) => {
    const note = document.createElement('div');
    note.dataset['testid'] = 'note';
    note.setAttribute('role', 'status');
    note.style.cssText = NOTE_STYLE;
    const remove = () => {
      note.remove();
      showFirst();
    };
    note.append(createText(text), createButton(close, remove));
    keepClicks(note);
    list.append(note);
    showFirst();
    return remove;
  };
}
