import type { PlayerIntent } from '../sim/flight';

const TAKE_OFF = 'Space';
const DROP = 'KeyE';
const ATTACK = 'KeyF';

/** Everything the game listens to, including the keys of the beak attack (#33). */
const GAME_KEYS: ReadonlySet<string> = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyF', TAKE_OFF, DROP]);

const TEXT_FIELDS = 'input, textarea, select, [contenteditable]';

/** Typing belongs to a text field, and Space presses a focused button. */
function belongsToPage({ target, code }: KeyboardEvent): boolean {
  // The window itself has no `closest`.
  const element = target as Partial<Element> | null;
  return !!element?.closest?.(code === TAKE_OFF ? `${TEXT_FIELDS}, button` : TEXT_FIELDS);
}

/** While it is not active, it ignores all keys, and reading it forgets those that were held before. */
export function createKeyboard(target: Window, isActive = () => true): () => PlayerIntent {
  const held = new Set<string>();
  /** Keys pressed since the last read, so that a tap between two steps still counts. */
  const pressed = new Set<string>();
  /**
   * Keys that were pressed or released since the keyboard became active. The repeats of any other key come from one that
   * was held before, such as in a menu. Null while that does not matter.
   */
  let fresh: Set<string> | null = null;
  target.addEventListener('keydown', (event) => {
    // macOS does not report the release of other keys while Cmd is held, so they would get stuck.
    if (event.metaKey) held.clear();
    // With Ctrl, Alt or Cmd it is a shortcut of the browser or the system.
    if (!isActive()) return;
    if (!event.repeat) fresh?.add(event.code);
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (!GAME_KEYS.has(event.code) || belongsToPage(event)) return;
    // No scrolling, and no search that starts while typing.
    event.preventDefault();
    if (fresh && !fresh.has(event.code)) return;
    held.add(event.code);
    if (!event.repeat) pressed.add(event.code);
  });
  target.addEventListener('keyup', (event) => {
    held.delete(event.code);
    if (isActive()) fresh?.add(event.code);
  });
  target.addEventListener('blur', () => {
    // A key held in a menu still does not count, though the window lost the focus meanwhile.
    if (isActive()) fresh = null;
    held.clear();
    pressed.clear();
  });

  const axis = (positive: string, negative: string) => Number(held.has(positive)) - Number(held.has(negative));
  return () => {
    if (!isActive()) {
      held.clear();
      pressed.clear();
      fresh = new Set();
    }
    const intent = {
      turn: axis('KeyD', 'KeyA'),
      climb: axis('KeyW', 'KeyS'),
      takeOff: pressed.has(TAKE_OFF),
      drop: pressed.has(DROP),
      attack: pressed.has(ATTACK),
    };
    pressed.clear();
    return intent;
  };
}
