import type { StripeStyle } from '../../look.ts';
import { CRYSTAL } from './crystal.ts';
import { FLAP } from './flap.ts';
import { LAMPS } from './lamps.ts';
import { NEON } from './neon.ts';
import { PLAIN } from './plain.ts';
import { TICKER } from './ticker.ts';
import { TUBE } from './tube.ts';
import type { Display } from './kit.ts';

/** Every kind of display the stripe can be. */
export const DISPLAYS: Readonly<Record<StripeStyle, Display>> = { lamps: LAMPS as Display, ticker: TICKER as Display, flap: FLAP as Display, tube: TUBE as Display, crystal: CRYSTAL as Display, neon: NEON as Display, plain: PLAIN as Display };
