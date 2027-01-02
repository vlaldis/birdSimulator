/** Crown and back, cheek, beak. Bright and far apart, so that a child who cannot read yet finds their own bird. */
const COLOURS = [
  ['#4fb04a', '#26323c', '#3a3f45'],
  ['#ffb11f', '#ff7a1a', '#26323c'],
  ['#3f9be8', '#fff3d6', '#26323c'],
  ['#ef4f5f', '#ffd60a', '#fffaec'],
  ['#9a6be0', '#ffb3d1', '#26323c'],
  ['#1fb5a5', '#ffe27a', '#ff7a1a'],
] as const;

/** The same name always gets the same bird. */
export function coloursOf(key: string): (typeof COLOURS)[number] {
  let hash = 7;
  for (const letter of key) hash = (hash * 31 + letter.codePointAt(0)!) % 9973;
  return COLOURS[hash % COLOURS.length]!;
}

/** The low-poly head of a parrot, looking right. Returns markup without any text of the player. */
export function birdBadge(key: string): string {
  const [crown, cheek, beak] = coloursOf(key);
  return `
    <svg class="bird" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="${crown}" d="M8 46 6 24 13 10 25 4 35 10 37 22 34 46Z"/>
      <path fill="#fff" fill-opacity=".28" d="M13 10 25 4 35 10 24 15Z"/>
      <path fill="#000" fill-opacity=".14" d="M6 24 13 10 24 15 16 30 8 46Z"/>
      <path fill="${cheek}" d="M24 15 35 10 37 22 33 33 22 31 18 23Z"/>
      <path fill="#000" fill-opacity=".1" d="M37 22 33 33 22 31Z"/>
      <path fill="${beak}" d="M35 12 43 16 46 24 42 32 40 25 36 25Z"/>
      <path fill="${beak}" d="M35 27 40 27 39 31 34 32Z"/>
      <circle cx="29" cy="18" r="4.6" fill="#fff"/><circle cx="30" cy="18" r="2.5" fill="#18263a"/>
    </svg>`;
}
