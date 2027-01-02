import { nextRandom, type RandomState } from '../../sim/random';

/** Parts of a person that not everyone has, as numbers of bits in `Look.options`. */
export const OPTION = {
  hair: 1,
  longHair: 2,
  bun: 3,
  curls: 4,
  /** The round part of a cap, a hat or a beanie. */
  crown: 5,
  visor: 6,
  brim: 7,
  bobble: 8,
  headscarf: 9,
  skirt: 10,
  backpack: 11,
  handbag: 12,
  beard: 13,
  // Without parts of their own: these only change colours.
  shortSleeves: 14,
  bareLegs: 15,
  openJacket: 16,
} as const;
export type Option = keyof typeof OPTION;

/** Appearance of one person. Colours are 0xRRGGBB. */
export interface Look {
  readonly skin: number;
  readonly hair: number;
  readonly top: number;
  readonly bottom: number;
  readonly shoes: number;
  /** Headwear and bags. */
  readonly accent: number;
  /** Width of the body; 1 is average. */
  readonly build: number;
  /** From -1, wide hips, to 1, wide shoulders. */
  readonly shape: number;
  readonly options: number;
}

const SKINS = [0xf6d3b8, 0xecbd95, 0xd9a074, 0xb97c50, 0x8f5a39, 0x643d2a];
const HAIRS = [0x2b211f, 0x46302a, 0x6e4529, 0xa8692f, 0xd9a94e, 0xb4492a, 0xb9b4ae, 0xe9e4da];
/** Stronger than the walls and the paving, so that people stand out from above. */
const TOPS = [0xd63f3a, 0x1f8f86, 0xf2b21f, 0x2d62c4, 0xfaf3e3, 0xee6f9a, 0xf0782c, 0x62a83c, 0x7b4bb0, 0x2c3a55, 0x5cb8dc];
const BOTTOMS = [0x36527f, 0x26324a, 0xb89a68, 0x4a474c, 0xeee2c8, 0x7c2f3c, 0x5b6b3f];
const SKIRTS = [0xc8344f, 0x27639b, 0xe8a32b, 0x2f8a6a, 0x8a4a9c, 0xf3ead6, 0x33384c];
const SHOES = [0x2a2526, 0x7a4a2b, 0xf5efe3, 0xc23a34, 0x2b4d80];
const ACCENTS = [0xe8c16e, 0xcf3b36, 0x2a7f79, 0xf5ead2, 0x334f8c, 0xe57b2e, 0x6a3f86, 0x3f8f46];

const bit = (option: Option) => 2 ** OPTION[option];
export const hasOption = ({ options }: Look, option: Option) => Math.floor(options / bit(option)) % 2 === 1;

/** The same look without one of its parts. */
export const without = (look: Look, option: Option): Look =>
  hasOption(look, option) ? { ...look, options: look.options - bit(option) } : look;

/** Derives an appearance from `Person.look`; the same number always gives the same one. */
export function lookOf(look: number): Look {
  const random: RandomState = { seed: look };
  const chance = (probability: number) => nextRandom(random) < probability;
  const between = (min: number, max: number) => min + (max - min) * nextRandom(random);
  const pick = (colors: readonly number[]) => colors[Math.floor(nextRandom(random) * colors.length)]!;

  const options = new Set<Option>();
  const wear = (...worn: Option[]) => worn.forEach((option) => options.add(option));

  const skirt = chance(0.3);
  const headscarf = chance(0.06);
  const style = nextRandom(random);
  if (headscarf) wear('headscarf');
  else if (style < 0.4) wear('hair');
  else if (style < 0.66 || (skirt && style < 0.76)) wear('hair', 'longHair');
  else if (style < 0.78) wear('hair', 'bun');
  else if (style < 0.92) wear('curls');
  // Everyone else is bald.

  if (!options.has('curls') && !options.has('bun') && !headscarf) {
    const hat = nextRandom(random);
    if (hat < 0.16) wear('crown', 'visor');
    else if (hat < 0.3) wear('crown', 'brim');
    else if (hat < 0.38) wear('crown', 'bobble');
  }
  if (!skirt && !headscarf && !options.has('longHair') && chance(0.3)) wear('beard');

  const top = pick(TOPS);
  const dress = skirt && chance(0.45);
  if (skirt) wear('skirt');
  if (chance(skirt ? 0.75 : 0.16)) wear('bareLegs');
  if (!headscarf && chance(0.45)) wear('shortSleeves');
  else if (!dress && chance(0.4)) wear('openJacket');
  const bag = nextRandom(random);
  if (bag < 0.2) wear('backpack');
  else if (bag < 0.38) wear('handbag');

  // Slim and average people are more common than heavy ones.
  const build = 0.86 + 0.44 * ((nextRandom(random) + nextRandom(random)) / 2) ** 1.4;
  return {
    skin: pick(SKINS),
    hair: pick(HAIRS),
    top,
    bottom: dress ? top : pick(skirt ? SKIRTS : BOTTOMS),
    shoes: pick(SHOES),
    accent: pick(ACCENTS),
    build,
    shape: skirt ? between(-1, 0) : between(-0.6, 1),
    options: [...options].reduce((sum, option) => sum + bit(option), 0),
  };
}
