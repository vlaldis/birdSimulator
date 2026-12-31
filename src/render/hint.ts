const STYLE = `
  position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%);
  box-sizing: border-box; max-width: calc(100vw - 32px); padding: 10px 18px; border-radius: 12px;
  background: rgb(24 38 52 / 78%); color: #fff;
  font: 600 16px/1.4 system-ui, sans-serif; text-align: center;
  pointer-events: none; user-select: none; transition: opacity 0.25s;
`;

/** Lists the controls at the bottom of the screen. Starts visible; the result shows or hides it. */
export function createHint(container: HTMLElement): (visible: boolean) => void {
  const hint = document.createElement('div');
  hint.style.cssText = STYLE;
  hint.textContent = 'Click to steer with the mouse (Esc releases it) · A/D/W/S · Gamepad: left stick';
  container.append(hint);

  let shown = true;
  return (visible) => {
    // Called every frame, so touch the page only when something changes.
    if (visible === shown) return;
    shown = visible;
    hint.style.opacity = visible ? '1' : '0';
  };
}
