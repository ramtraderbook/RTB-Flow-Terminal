import type { StripePainter } from './painter.ts';
import type { Room } from './kit.ts';

/**
 * The stripe this page wears, for the pictures that show it elsewhere (argus-stripe-figure.ts on its Guide page): makes one of its kind, in the theme's
 * colours. Null while it is the usual one, or none: they draw that themselves. Kept apart from the displays, so that a Guide without them does not load them.
 */
export const worn: { make: ((room: Room) => StripePainter) | null; /** Another one each time it changes. */ key: string } = { make: null, key: '' };
