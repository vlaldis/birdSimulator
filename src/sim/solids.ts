import { mapForAttack } from './attack';
import { CITY, type Building } from './city';
import { CITY_DESIGN } from './city-design';
import { furnishStreets, seatsOf, type Furniture, type Seat } from './furniture';
import { RIVER, RIVER_SOLIDS } from './river';
import { mapSolids } from './solid-map';

export const FURNITURE: readonly Furniture[] = furnishStreets(CITY, RIVER.cells);
export const SEATS: readonly Seat[] = seatsOf(FURNITURE);

const ROOF_UNITS = CITY_DESIGN.flatMap(({ roof }) => roof.map(({ box }) => box));

/** Everything the bird collides with, and water: the buildings, then all roof units, the furniture of the streets and the river. */
export const SOLIDS: readonly Building[] = [...CITY, ...ROOF_UNITS, ...FURNITURE.map(({ box }) => box), ...RIVER_SOLIDS];

/**
 * The same without trunks and lamps: what stops the camera and the drops. Otherwise every post that passes would push
 * the camera and make the landing ring jump.
 */
export const BROAD_SOLIDS: readonly Building[] = SOLIDS.filter(({ post }) => !post);

/** Those of `SOLIDS` that matter to a bird at this place. */
export const solidsNear = mapSolids(SOLIDS);
export const ATTACK_SOLIDS = mapForAttack(SOLIDS);
