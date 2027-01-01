const STYLE = `
  position: fixed; left: 16px; right: 16px; bottom: 24px; width: fit-content; margin: 0 auto;
  box-sizing: border-box; padding: 10px 18px; border-radius: 12px;
  display: flex; flex-wrap: wrap; justify-content: center; gap: 0 24px;
  background: rgb(24 38 52 / 78%); color: #fff;
  font: 600 15px/1.5 system-ui, sans-serif; text-align: center;
  pointer-events: none; user-select: none; transition: opacity 0.25s;
`;

const LAND = 'Hold down near the ground: land';
const POOP = 'E or gamepad X: poop';
const PECK = 'Left button, F or gamepad B: peck';
const LOOK = 'Right button or right stick: look around';

/** A narrow window breaks lines only between the parts. */
const TEXTS = {
  flight: ['Click to steer with the mouse, Esc to stop', 'W/A/S/D or left stick: steer', LAND, POOP, PECK, LOOK],
  land: [LAND],
  ground: ['Space or gamepad A: take off', 'W/A/S/D, mouse or left stick: walk', POOP, PECK, LOOK],
};

export type Hint = keyof typeof TEXTS;

/** Lists the controls at the bottom of the screen. Starts with those for flight; the result changes or hides it. */
export function createHint(container: HTMLElement): (hint: Hint | null) => void {
  const element = document.createElement('div');
  element.style.cssText = STYLE;
  element.dataset['testid'] = 'hint';
  const show = (hint: Hint) =>
    element.replaceChildren(
      ...TEXTS[hint].map((text) => {
        const part = document.createElement('span');
        part.textContent = text;
        return part;
      }),
    );
  show('flight');
  container.append(element);

  let shown: Hint | null = 'flight';
  return (hint) => {
    // Called every frame, so touch the page only when something changes.
    if (hint === shown) return;
    shown = hint;
    // A hidden hint keeps its text while it fades out.
    if (hint) show(hint);
    element.style.opacity = hint ? '1' : '0';
  };
}
