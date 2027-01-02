import type { Score } from '../sim/street-life';

/** A streak is worth showing from this many hits in a row. */
const SHORTEST_STREAK = 2;

const PANEL_STYLE = `
  position: fixed; left: 20px; top: var(--hud-top, 20px); display: flex; align-items: center; gap: 12px;
  padding: 8px 20px 8px 12px; border-radius: 18px;
  background: rgb(24 38 52 / 78%); color: #fff; font: 900 40px/1 system-ui, sans-serif;
  font-variant-numeric: tabular-nums; pointer-events: none; user-select: none;
`;
const STREAK_STYLE = `
  padding: 5px 10px 6px; border-radius: 10px; background: #ffd60a; color: #18263a;
  font: 800 18px/1.1 system-ui, sans-serif; transform-origin: left center;
`;
/** A splat with a dark middle. */
const ICON = `
  <svg width="44" height="44" viewBox="-22 -22 44 44" aria-hidden="true">
    <path fill="#fffaec" d="M0-20 3-11 11-16 9-7 19-6 11 0 18 8 8 7 9 17 2 10-3 21-5 10-14 15-10 6-20 4-11-1-17-10-8-8-8-17-2-11Z"/>
    <circle cx="1" cy="0" r="5" fill="#77743f"/>
  </svg>`;
const POP: Keyframe[] = [{ transform: 'scale(1)' }, { transform: 'scale(1.45) rotate(-6deg)' }, { transform: 'scale(1)' }];
const POP_TIME = 280;

/** What to show beside the number of people hit; empty when there is no streak. */
export const streakText = ({ streak }: Pick<Score, 'streak'>) => (streak < SHORTEST_STREAK ? '' : `${streak} in a row!`);

/** Counts the people hit, in the top left corner. */
export function createHud(container: HTMLElement): (score: Score) => void {
  const panel = document.createElement('div');
  panel.dataset['testid'] = 'score';
  panel.style.cssText = PANEL_STYLE;
  panel.innerHTML = ICON;
  const hits = document.createElement('span');
  hits.dataset['testid'] = 'hits';
  hits.style.display = 'inline-block';
  hits.textContent = '0';
  const streak = document.createElement('span');
  streak.dataset['testid'] = 'streak';
  streak.style.cssText = STREAK_STYLE;
  streak.style.display = 'none';
  panel.append(hits, streak);
  container.append(panel);

  let shownHits = 0;
  let shownStreak = 0;
  return (score) => {
    // Called every frame, so touch the page only when something changes.
    if (score.hits !== shownHits) {
      shownHits = score.hits;
      hits.textContent = String(score.hits);
      hits.animate(POP, POP_TIME);
    }
    if (score.streak === shownStreak) return;
    const grew = score.streak > shownStreak;
    shownStreak = score.streak;
    const text = streakText(score);
    streak.textContent = text;
    streak.style.display = text ? 'inline-block' : 'none';
    if (text && grew) streak.animate(POP, POP_TIME);
  };
}
