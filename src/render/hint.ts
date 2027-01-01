const STYLE = `
  position: fixed; left: 16px; right: 16px; bottom: 24px; width: fit-content; margin: 0 auto;
  box-sizing: border-box; padding: 10px 18px; border-radius: 12px;
  background: rgb(24 38 52 / 78%); color: #fff;
  font: 600 16px/1.4 system-ui, sans-serif; text-align: center;
  pointer-events: none; user-select: none; transition: opacity 0.25s;
`;

const TEXTS = {
  flight: 'Click to steer with the mouse (Esc releases it) · A/D/W/S · Gamepad: left stick · Look around: hold right mouse button or right stick',
  ground: 'Space or gamepad A: take off · W/S walk · A/D turn · Mouse or left stick also work · Look: right mouse button or right stick',
};

export type Hint = keyof typeof TEXTS;

/** Lists the controls at the bottom of the screen. Starts with those for flight; the result changes or hides it. */
export function createHint(container: HTMLElement): (hint: Hint | null) => void {
  const element = document.createElement('div');
  element.style.cssText = STYLE;
  element.textContent = TEXTS.flight;
  container.append(element);

  let shown: Hint | null = 'flight';
  return (hint) => {
    // Called every frame, so touch the page only when something changes.
    if (hint === shown) return;
    shown = hint;
    // A hidden hint keeps its text while it fades out.
    if (hint) element.textContent = TEXTS[hint];
    element.style.opacity = hint ? '1' : '0';
  };
}
