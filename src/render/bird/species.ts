/** Looks of a bird species. How a species flies belongs in `src/sim/`. */
export interface BirdSpecies {
  id: string;
  name: string;
  /** Bill to tail tip in game metres; everything below is a fraction of it. */
  length: number;
  /** How much it bounces in flight, 1 = like the nanday. */
  bounciness: number;
  proportions: {
    bodyLength: number;
    bodyWidth: number;
    headSize: number;
    billSize: number;
    /** Lengths of one wing, shoulder to wrist and wrist to tip. */
    innerWing: number;
    outerWing: number;
    wingChord: number;
    tailLength: number;
    tailWidth: number;
    legLength: number;
  };
  colors: {
    body: number;
    belly: number;
    breast: number;
    hood: number;
    bill: number;
    eyeRing: number;
    eye: number;
    coverts: number;
    flightFeathers: number;
    underwing: number;
    tail: number;
    tailTip: number;
    tailUnder: number;
    thighs: number;
    feet: number;
  };
}

/** Aratinga nenday, at real scale: 30 cm long, 40 cm wingspan. */
export const NANDAY: BirdSpecies = {
  id: 'nanday',
  name: 'Nanday conure',
  length: 0.3,
  bounciness: 1,
  proportions: {
    bodyLength: 0.34,
    bodyWidth: 0.19,
    headSize: 0.135,
    billSize: 0.064,
    innerWing: 0.235,
    outerWing: 0.38,
    wingChord: 0.2,
    tailLength: 0.5,
    tailWidth: 0.11,
    legLength: 0.08,
  },
  colors: {
    body: 0x45a82a,
    belly: 0x93cf3f,
    breast: 0x4b9fce,
    hood: 0x19181d,
    bill: 0x2b292f,
    eyeRing: 0xf0eadf,
    eye: 0x24120c,
    coverts: 0x55b52c,
    flightFeathers: 0x1a2a68,
    underwing: 0x3f4756,
    tail: 0x4a9c2c,
    tailTip: 0x2359b5,
    tailUnder: 0x383f50,
    thighs: 0xe0262b,
    feet: 0xb98d80,
  },
};
