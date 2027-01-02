import type { Score } from '../sim/street-life';

/** A streak is worth showing from this many hits in a row. */
const SHORTEST_STREAK = 2;

/**
 * Two numbers beside each other, with the series of hits hanging under the hits. In a narrow window the small picture of
 * the last person takes the right half, so there the numbers stand below each other. Notes go below, see `notice.ts`.
 */
const STYLE = `
  .score {
    position: fixed; left: 20px; top: var(--hud-top, 20px); display: flex; gap: 6px 18px; padding: 8px 16px 8px 10px;
    border-radius: 18px; background: rgb(24 38 52 / 78%); color: #fff; font: 900 34px/1 system-ui, sans-serif;
    font-variant-numeric: tabular-nums; pointer-events: none; user-select: none;
  }
  .score .count { position: relative; display: flex; align-items: center; gap: 8px; }
  .score svg { flex: none; width: 38px; height: 38px; }
  .score .number { display: inline-block; }
  .score .streak {
    position: absolute; left: 0; top: 39px; padding: 3px 10px 4px; border-radius: 9px; background: #ffd60a; color: #18263a;
    font: 800 15px/1.1 system-ui, sans-serif; white-space: nowrap; transform-origin: left center;
  }
  @media (max-width: 560px) {
    .score { flex-direction: column; }
    .score .count { flex-wrap: wrap; max-width: 109px; }
    .score .streak { position: static; padding: 3px 7px 4px; font-size: 14px; }
  }
`;
/** A splat with a dark middle. */
const SPLAT = `
  <svg viewBox="-22 -22 44 44" aria-hidden="true">
    <path fill="#fffaec" d="M0-20 3-11 11-16 9-7 19-6 11 0 18 8 8 7 9 17 2 10-3 21-5 10-14 15-10 6-20 4-11-1-17-10-8-8-8-17-2-11Z"/>
    <circle cx="1" cy="0" r="5" fill="#77743f"/>
  </svg>`;
/** The head of a parrot with its beak open, and the stars that somebody sees. */
const BEAK = `
  <svg viewBox="-22 -22 44 44" aria-hidden="true">
    <path fill="#4fb04a" d="M-21 21-20-6-12-18 0-20 6-12 4 6-4 21Z"/>
    <path fill="#fff" fill-opacity=".28" d="M-20-6-12-18 0-20-8-8Z"/>
    <path fill="#000" fill-opacity=".14" d="M-21 21-20-6-8-8-12 8Z"/>
    <path fill="#ffb11f" d="M0-15 11-12 17-3 15 8 10 1 2 0Z"/>
    <path fill="#ffd98a" d="M0-15 11-12 17-3 5-7Z"/>
    <path fill="#e8891a" d="M1 4 9 7 5 14-2 12Z"/>
    <circle cx="-5" cy="-7" r="4.4" fill="#fff"/><circle cx="-4" cy="-7" r="2.4" fill="#18263a"/>
    <path stroke="#ff4f5e" stroke-width="3.4" stroke-linecap="round" d="M17 13 21 17M12 16 13 21M18-12 21-15"/>
  </svg>`;
const POP: Keyframe[] = [{ transform: 'scale(1)' }, { transform: 'scale(1.45) rotate(-6deg)' }, { transform: 'scale(1)' }];
const POP_TIME = 280;

/** What to show beside the number of people hit; empty when there is no streak. */
export const streakText = ({ streak }: Pick<Score, 'streak'>) => (streak < SHORTEST_STREAK ? '' : `${streak} in a row!`);

/** Counts the people hit and the people pecked, in the top left corner. */
export function createHud(container: HTMLElement): (score: Score) => void {
  const style = document.createElement('style');
  style.textContent = STYLE;
  const panel = document.createElement('div');
  panel.dataset['testid'] = 'score';
  panel.className = 'score';
  container.append(style, panel);

  /** One picture with its number, which jumps when it grows. */
  function createCount(name: string, icon: string): { element: HTMLElement; show: (count: number) => void } {
    const element = document.createElement('div');
    element.className = 'count';
    element.innerHTML = icon;
    const number = document.createElement('span');
    number.dataset['testid'] = name;
    number.className = 'number';
    number.textContent = '0';
    element.append(number);
    panel.append(element);
    let shown = 0;
    return {
      element,
      show(count) {
        // Called every frame, so touch the page only when something changes.
        if (count === shown) return;
        shown = count;
        number.textContent = String(count);
        number.animate(POP, POP_TIME);
      },
    };
  }
  const hits = createCount('hits', SPLAT);
  const pecks = createCount('pecks', BEAK);

  const streak = document.createElement('span');
  streak.dataset['testid'] = 'streak';
  streak.className = 'streak';
  streak.style.display = 'none';
  hits.element.append(streak);

  // In a narrow window the series makes the panel higher.
  new ResizeObserver(() => {
    document.documentElement.style.setProperty('--hud-height', `${panel.offsetHeight}px`);
  }).observe(panel);

  let shownStreak = 0;
  return (score) => {
    hits.show(score.hits);
    pecks.show(score.pecks);
    if (score.streak === shownStreak) return;
    const grew = score.streak > shownStreak;
    shownStreak = score.streak;
    const text = streakText(score);
    streak.textContent = text;
    streak.style.display = text ? 'inline-block' : 'none';
    if (text && grew) streak.animate(POP, POP_TIME);
  };
}
