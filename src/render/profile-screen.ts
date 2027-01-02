import { checkName, isPossibleKey, type ProfileEntry, type ProfileKey } from '../profiles/profile';
import { IMPOSSIBLE_NAME, newerText, notDeleted } from '../profiles/problems';
import type { ChooseProfile, ProfileChoice } from '../profiles/screen';
import { keepClicks } from './notice';
import { birdBadge } from './profile-badge';
import {
  bestText,
  DAMAGED_TEXT,
  deleteText,
  lastPlayedText,
  memoryOnlyText,
  NAME_PROBLEMS,
  nameOf,
  privacyText,
} from './profile-text';

/**
 * The title lies above it and fades away from it. Whatever has the focus is yellow, also after a click, because a
 * gamepad and the arrow keys go on from there.
 */
const STYLE = `
  /* Score, hints and notes would only distract behind it. */
  body > :not(canvas, .players, #title, [data-testid=message]) { visibility: hidden; }
  .players {
    position: fixed; inset: 0; box-sizing: border-box; padding: 16px; overflow: auto; outline: none;
    display: flex; flex-direction: column; align-items: center;
    background: linear-gradient(rgb(63 143 220 / 55%), rgb(143 202 240 / 20%) 45%, rgb(24 38 52 / 25%));
    color: #fff; font: 600 17px/1.4 system-ui, sans-serif; user-select: none;
  }
  .players [hidden] { display: none; }
  .players h2, .players p, .players ul { margin: 0; padding: 0; }
  .players h2 {
    margin-top: auto; padding-bottom: 14px; font-size: min(52px, 10vw, 13vh); font-weight: 900; line-height: 1;
    letter-spacing: -0.02em; text-align: center; text-shadow: 0 0.07em 0 #2a6cae, 0 0 0.35em rgb(24 38 52 / 45%);
  }
  .players .card {
    box-sizing: border-box; width: 100%; max-width: 520px; min-height: 0; margin-bottom: auto; padding: 18px;
    border-radius: 18px; display: flex; flex-direction: column; gap: 12px; background: rgb(24 38 52 / 90%);
  }
  .players .side { display: flex; flex-direction: column; gap: 10px; }
  .players ul { display: flex; flex-direction: column; gap: 8px; list-style: none; overflow: auto; min-height: 76px; border-radius: 14px; }
  .players li { display: flex; gap: 6px; flex: none; }
  .players button {
    box-sizing: border-box; border: 0; border-radius: 14px; padding: 11px 16px 12px; background: #35506b; color: #fff;
    font: 800 17px/1.2 system-ui, sans-serif; cursor: pointer; touch-action: manipulation; overflow-wrap: anywhere;
  }
  .players button:hover { background: #46688a; }
  .players button.main { background: #ffd60a; color: #18263a; }
  .players button.danger { background: #c8243a; }
  .players button:focus { outline: none; background: #ffd60a; color: #18263a; box-shadow: inset 0 0 0 3px #18263a, inset 0 0 0 6px #fff; }
  .players button.danger:focus { background: #c8243a; color: #fff; }
  .players .player { flex: 1; min-width: 0; display: flex; align-items: center; gap: 12px; padding: 8px 14px; text-align: left; }
  .players .player[aria-disabled=true] { background: #2a3b4e; cursor: default; }
  .players .player[aria-disabled=true] .bird { opacity: 0.45; }
  .players .player[aria-disabled=true]:focus { background: #d9c98a; }
  .players .bird { flex: none; width: 44px; height: 44px; }
  .players .name { display: block; font-size: 21px; }
  .players .facts { display: block; font-size: 14px; font-weight: 600; line-height: 1.35; }
  /* A whole part moves to the next line before it breaks. */
  .players .together { display: inline-block; max-width: 100%; }
  .players .words { min-width: 0; }
  .players .delete { flex: none; width: 48px; padding: 0; display: grid; place-items: center; }
  .players .delete svg { width: 22px; height: 22px; }
  .players form { display: flex; flex-direction: column; gap: 10px; }
  .players label { font-size: 19px; font-weight: 800; }
  .players input {
    box-sizing: border-box; width: 100%; padding: 10px 14px 11px; border: 3px solid #8fcaf0; border-radius: 14px;
    background: #fff; color: #18263a; font: 800 22px/1.2 system-ui, sans-serif; user-select: text;
  }
  .players input:focus { outline: none; border-color: #ffd60a; }
  .players input[aria-invalid=true] { border-color: #ff7a86; }
  .players .error { color: #ffc2c8; font-size: 16px; font-weight: 700; }
  .players .problem { padding: 9px 14px 10px; border-radius: 12px; background: #ffe9b0; color: #18263a; font-size: 16px; font-weight: 700; }
  .players .note { font-size: 13px; line-height: 1.4; color: #dbe7f2; }
  .players .question { font-size: 20px; font-weight: 800; overflow-wrap: anywhere; }
  @media (min-width: 600px) {
    .players .card.wide { max-width: 820px; display: grid; grid-template: auto minmax(0, 1fr) / minmax(0, 1fr) 250px; gap: 0 18px; }
    .players .card.wide > .problem { grid-column: 1 / -1; margin-bottom: 12px; }
    .players .card.wide ul { grid-row: 2; max-height: 432px; }
    .players .card.wide .side { grid-row: 2; overflow: auto; }
  }
  @media (max-height: 420px) {
    .players { padding: 10px 16px; }
    .players h2 { padding-bottom: 8px; }
    .players .card { padding: 12px 14px; gap: 8px; }
    .players .side, .players form { gap: 7px; }
    .players .note { font-size: 12px; line-height: 1.35; }
    .players button { padding: 8px 14px 9px; }
    .players .problem { padding: 6px 12px 7px; font-size: 13px; line-height: 1.3; }
    .players .card.wide > .problem { margin-bottom: 8px; }
  }
`;
const BIN = `
  <svg viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M3 6h16M8 6V3h6v3M5 6l1 13h10l1-13M9 10v5M13 10v5"/>
  </svg>`;

/** Where the arrow keys and the gamepad stop. The bins are beside that way, so that nobody deletes by accident. */
const STOPS = 'button:not(.delete), input';

function create<Tag extends keyof HTMLElementTagNameMap>(
  tag: Tag,
  className = '',
  text = '',
): HTMLElementTagNameMap[Tag] {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

function createButton(label: string, press: () => void, className = ''): HTMLButtonElement {
  const button = create('button', className, label);
  button.type = 'button';
  button.addEventListener('click', press);
  return button;
}

/**
 * "Who is playing?" over the whole page. While it is open, no click and no pressed key gets to the game. A released key
 * does, because the game would otherwise think that a key held at the opening is held for ever.
 */
export const chooseProfile: ChooseProfile = (container, options) =>
  new Promise<ProfileChoice>((resolve) => {
    const { current, taken, durable, desktop, readMenu, onDelete } = options;
    let entries = [...options.entries];
    /** What Esc and the back button of a gamepad do. */
    let goBack: (() => void) | null = null;

    const screen = create('div', 'players');
    screen.dataset['testid'] = 'profile-screen';
    screen.setAttribute('role', 'dialog');
    screen.setAttribute('aria-modal', 'true');
    screen.setAttribute('aria-labelledby', 'players-title');
    // Takes the focus when the player clicks beside the buttons, so that keys still come here.
    screen.tabIndex = -1;
    const heading = create('h2', '', 'Who is playing?');
    heading.id = 'players-title';
    const card = create('div', 'card');
    screen.append(create('style', '', STYLE), heading, card);

    const close = (choice: ProfileChoice) => {
      window.removeEventListener('keydown', catchKey, true);
      cancelAnimationFrame(frame);
      screen.remove();
      resolve(choice);
    };

    const find = (key: ProfileKey) => entries.find((entry) => entry.key === key);
    /** Why this player cannot be opened. */
    const obstacle = (entry: ProfileEntry) => {
      if (entry.state === 'newer') return newerText(desktop);
      if (entry.state === 'damaged' && !isPossibleKey(entry.key)) return IMPOSSIBLE_NAME;
      return taken.includes(entry.key) ? `${nameOf(entry)} is already playing.` : null;
    };

    /** A line that is read out when it changes. */
    function createProblem(text = ''): { element: HTMLElement; show: (text: string) => void } {
      const element = create('p', 'problem');
      element.dataset['testid'] = 'profile-problem';
      element.setAttribute('role', 'alert');
      const show = (text: string) => {
        element.textContent = text;
        element.hidden = !text;
        // The line takes room from the list, which could cover the player whom it is about.
        if (card.contains(document.activeElement)) document.activeElement!.scrollIntoView({ block: 'nearest' });
      };
      show(text);
      return { element, show };
    }

    /** The button during play and the notes, which every list and name field has below it. */
    const createPrivacyNote = () => create('p', 'note', privacyText(desktop));

    function createFooter(): HTMLElement[] {
      const footer: HTMLElement[] = [];
      if (current) {
        const resume = () => close(current);
        footer.push(createButton('Back to the game', resume, 'resume'));
        goBack ??= resume;
      }
      if (!durable) footer.push(create('p', 'problem', memoryOnlyText(desktop)));
      footer.push(createPrivacyNote());
      return footer;
    }

    function createRow(entry: ProfileEntry, explain: (text: string) => void): HTMLLIElement {
      const name = nameOf(entry);
      const blocked = obstacle(entry);
      const row = create('li');
      const button = createButton('', () => (blocked ? explain(blocked) : close({ key: entry.key, name })), 'player');
      button.dataset['key'] = entry.key;
      // Still takes the focus, so that the reason is found.
      if (blocked) button.setAttribute('aria-disabled', 'true');
      button.innerHTML = birdBadge(entry.key);
      const words = create('span', 'words');
      const facts = create('span', 'facts');
      if (blocked) facts.textContent = blocked;
      else if (entry.state === 'ok') {
        const { best, lastPlayed } = entry.profile;
        // A narrow row breaks the line only between the two.
        facts.append(create('span', 'together', `${bestText(best)} ·`), ' ', create('span', 'together', lastPlayedText(lastPlayed, new Date())));
      } else facts.textContent = DAMAGED_TEXT;
      words.append(create('span', 'name', name), facts);
      button.append(words);
      row.append(button);
      if (entry.state !== 'newer' && entry.key !== current?.key && !taken.includes(entry.key)) {
        const bin = createButton('', () => showQuestion(entry), 'delete');
        bin.innerHTML = BIN;
        bin.title = `Delete ${name}`;
        bin.setAttribute('aria-label', bin.title);
        row.append(bin);
      }
      return row;
    }

    function showList(selected: ProfileKey | null, text = '') {
      // Not in the list when there is no room to store them. Then nothing else may take a quick Enter.
      const isUnlisted = current !== null && !find(current.key);
      const focusResume = () => card.querySelector<HTMLElement>('.resume')?.focus();
      if (!entries.length) {
        showNameField(text);
        if (isUnlisted) focusResume();
        return;
      }
      goBack = null;
      const problem = createProblem(text);
      const list = create('ul');
      list.setAttribute('aria-label', 'Players');
      list.append(...entries.map((entry) => createRow(entry, problem.show)));
      const side = create('div', 'side');
      side.append(createButton('New player', () => showNameField()), ...createFooter());
      card.className = 'card wide';
      card.replaceChildren(problem.element, list, side);
      if (isUnlisted && selected === current.key) return focusResume();
      const buttons = [...list.querySelectorAll<HTMLElement>('.player')];
      (buttons.find((button) => button.dataset['key'] === selected) ?? buttons[0])!.focus();
    }

    function showNameField(text = '') {
      goBack = entries.length ? () => showList(options.preselected) : null;
      const problem = createProblem(text);
      const form = create('form');
      form.noValidate = true;
      const label = create('label', '', 'Your name');
      label.htmlFor = 'player-name';
      const input = create('input');
      input.id = 'player-name';
      input.type = 'text';
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.setAttribute('aria-describedby', 'player-name-error');
      const error = create('p', 'error');
      error.id = 'player-name-error';
      error.dataset['testid'] = 'name-error';
      error.setAttribute('role', 'alert');
      const play = create('button', 'main', 'Play');
      play.type = 'submit';

      const explain = (reason: string) => {
        error.textContent = reason;
        error.hidden = !reason;
        input.setAttribute('aria-invalid', String(!!reason));
      };
      /** The player with the typed name, or why there cannot be one. */
      const read = (): { choice: ProfileChoice; exists: boolean } | { reason: string; empty: boolean } => {
        const check = checkName(input.value);
        if (!check.ok) return { reason: NAME_PROBLEMS[check.reason], empty: check.reason === 'empty' };
        const entry = find(check.key);
        const reason = entry && obstacle(entry);
        if (reason) return { reason, empty: false };
        const exists = entry?.state === 'ok';
        return { choice: { key: check.key, name: exists ? entry.profile.name : check.name }, exists };
      };
      const check = () => {
        const result = read();
        // An empty field needs no explanation until the player wants to go on.
        explain('reason' in result && !result.empty ? result.reason : '');
        play.textContent = 'choice' in result && result.exists ? `Continue as ${result.choice.name}` : 'Play';
      };
      input.addEventListener('input', check);
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        const result = read();
        if ('choice' in result) return close(result.choice);
        explain(result.reason);
        input.focus();
      });
      check();
      form.append(label, input, error, play);
      const side = create('div', 'side');
      if (goBack) side.append(createButton('Back to the list', goBack));
      side.append(...createFooter());
      card.className = 'card';
      card.replaceChildren(problem.element, form, side);
      input.focus();
    }

    function showQuestion(entry: ProfileEntry) {
      const name = nameOf(entry);
      goBack = () => showList(entry.key);
      const question = create('p', 'question', deleteText(name));
      question.setAttribute('role', 'alert');
      let deleting = false;
      const remove = async () => {
        if (deleting) return;
        deleting = true;
        goBack = null;
        try {
          await onDelete(entry.key);
        } catch (error) {
          return showList(entry.key, error instanceof Error ? error.message : notDeleted(name));
        }
        entries = entries.filter(({ key }) => key !== entry.key);
        showList(options.preselected);
      };
      const keep = createButton(`Keep ${name}`, () => !deleting && showList(entry.key));
      card.className = 'card';
      card.replaceChildren(question, keep, createButton(`Delete ${name}`, () => void remove(), 'danger'), createPrivacyNote());
      // The harmless answer, in case the player presses on.
      keep.focus();
    }

    /** Moves the focus among the stops, round and round. */
    function move(step: 1 | -1) {
      const stops = [...card.querySelectorAll<HTMLElement>(STOPS)];
      const focused = document.activeElement;
      // From a bin it goes on from its player.
      const from = stops.indexOf((focused?.closest('li')?.querySelector('.player') ?? focused) as HTMLElement);
      stops[from < 0 ? 0 : (from + step + stops.length) % stops.length]?.focus();
    }

    /** Keeps Tab on the screen, which covers everything else. */
    function wrapTab(event: KeyboardEvent) {
      const all = [...card.querySelectorAll<HTMLElement>('button, input')];
      const edge = event.shiftKey ? all[0] : all.at(-1);
      if (document.activeElement !== edge && document.activeElement !== screen) return;
      event.preventDefault();
      (event.shiftKey ? all.at(-1) : all[0])?.focus();
    }

    screen.addEventListener('keydown', (event) => {
      event.stopPropagation();
      // While a letter is being put together, the keys belong to the keyboard of that language.
      if (event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;
      const focused = document.activeElement;
      if (event.key === 'Tab') return wrapTab(event);
      if (event.key === 'ArrowDown') move(1);
      else if (event.key === 'ArrowUp') move(-1);
      else if (event.key === 'Escape') goBack?.();
      else if (event.key === 'ArrowRight' && focused?.matches('.player')) {
        focused.parentElement!.querySelector<HTMLElement>('.delete')?.focus();
      } else if (event.key === 'ArrowLeft' && focused?.matches('.delete')) {
        focused.parentElement!.querySelector<HTMLElement>('.player')?.focus();
      }
      // A key still held from before, such as Enter that opened the page, must not choose anybody.
      else if (!(event.repeat && event.key === 'Enter')) return;
      event.preventDefault();
    });
    keepClicks(screen);

    /** Keys pressed while nothing has the focus would go to the game. */
    function catchKey(event: KeyboardEvent) {
      if (document.activeElement !== document.body && document.activeElement !== null) return;
      event.stopImmediatePropagation();
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      event.preventDefault();
      move(1);
    }
    window.addEventListener('keydown', catchKey, true);

    let frame = requestAnimationFrame(function readPad() {
      // First, because a choice below cancels it.
      frame = requestAnimationFrame(readPad);
      const action = readMenu();
      if (action === 'down') move(1);
      else if (action === 'up') move(-1);
      else if (action === 'back') goBack?.();
      else if (action === 'confirm') {
        const focused = document.activeElement;
        if (focused instanceof HTMLInputElement) focused.form?.requestSubmit();
        else if (focused instanceof HTMLButtonElement && card.contains(focused)) focused.click();
        else move(1);
      }
    });

    container.append(screen);
    showList(options.preselected, options.problem);
  });
