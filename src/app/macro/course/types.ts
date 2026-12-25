import type { ChapterId } from './order.ts';
import type { Low, Needs, Truth } from './truth.ts';

/**
 * What the course is written in. A chapter is a set of questions; each says what the chart shows, what is asked, how it is answered, and what follows
 * from every answer: the page's reply to exactly that answer, and the question it leads to. All of it is plain data and pure functions, so a test can
 * give every answer there is and read what comes back (tests/macro-course.test.mts). Drawing is the board's (board.ts), the dialogue the panel's (panel.ts).
 */
export type Answer =
  | { readonly kind: 'dk' }
  | { readonly kind: 'none' }
  | { readonly kind: 'count'; readonly n: number }
  | { readonly kind: 'day'; readonly day: number }
  | { readonly kind: 'price'; readonly price: number }
  | { readonly kind: 'key'; readonly key: string }
  | { readonly kind: 'set'; readonly ids: readonly string[] }
  | { readonly kind: 'edges'; readonly lo: number; readonly hi: number }
  /** Two lengths in days, and how many such pairs were looked at before. */
  | { readonly kind: 'pair'; readonly a: number; readonly b: number; readonly looked: number };

/** What is remembered of a person, on their device alone. Somebody who enters a later chapter directly lacks some of it, so every use has a fallback. */
export interface Memory {
  /** How often they said "I don't know". */
  dk: number;
  /** The day they called too hot (heat), and how far it had to fall, in per cent. */
  called?: number; fall?: number;
  /** Where the line they laid under the lows ended: drawn without knowing what came, and once more afterwards (line). */
  line1?: number; line2?: number;
  /** The two lengths their own signal is made of, how many pairs they looked at to find it, and how sure they were of it, in per cent (pair). */
  short?: number; long?: number; looked?: number; trust?: number;
  /** What they think it cost to make a coin on the high of 2025, in dollars (cost). */
  costs?: number;
  /** How many draws of three days they made, and how many of these had a higher price a year later after all three (halving). */
  draws?: number; hits?: number;
  /** The day of their own coin (loss). */
  coin?: number;
  /** Of a hundred coins, how many have to change hands for a price to count for all (worth). */
  hands?: number;
  /** Their first guess of the coins at a loss. */
  g1?: number;
  /** They came by way of the old coins, not of the young ones. */
  old?: boolean;
  worst?: Low; worst2?: Low; by?: Measure;
  /** They placed the average sticker about right. */
  near?: boolean;
  /** How much further the price may fall after a good sign, in per cent (`lent`: that was given to them, for want of a limit of their own); the number their own bell rings at. */
  limit?: number; lent?: boolean; bell?: number; picked?: readonly string[];
  /** The bells they set without knowing the end, in 2012, 2016 and 2024. */
  bells?: readonly number[];
  /** The day their coin of 2013 moved (fewer). */
  moved?: number;
  sure1?: number; sure2?: number; sure3?: number; witnesses?: number;
  /** The three questions asked about an unknown day, the one they held on to, whether they knew the day, and the edges they set (as multiples of the day's price). */
  three?: readonly CardId[]; held?: CardId; knew?: boolean; first?: Edges; second?: Edges; five?: Edges; now?: Edges; half?: number;
}
export type Measure = 'number' | 'sticker' | 'high';
export type CardId = 'loss' | 'sticker' | 'high' | 'recent' | 'long' | 'taken' | 'lamps' | 'bell';
export interface Edges { readonly lo: number; readonly hi: number }

/** What a question knows: the numbers, the person, and how often it has been tried in a row. */
export interface Ctx { readonly T: Truth; readonly m: Memory; readonly tries: number }

export type Tone = 'loss' | 'profit' | 'plain' | 'accent';
/** What is drawn over the chart. */
export type Mark =
  /** A price across the whole chart. `under`: its words belong under it, so that those of several lines are read the same way. */
  | { readonly k: 'line'; readonly price: number; readonly words?: string; readonly tone?: Tone; readonly dashed?: boolean; readonly under?: boolean }
  /** A day, by a ring where it closed. */
  | { readonly k: 'flag'; readonly day: number; readonly words?: string; readonly tone?: Tone; readonly under?: boolean }
  /** A coin on the day it last moved, with its sticker. */
  | { readonly k: 'coin'; readonly day: number; readonly words?: string; readonly loss?: boolean }
  | { readonly k: 'band'; readonly lo: number; readonly hi: number; readonly words?: string; readonly tone?: Tone; readonly from?: number; readonly to?: number }
  /** A stretch of days. */
  | { readonly k: 'days'; readonly from: number; readonly to: number; readonly words?: string; readonly tone?: Tone }
  /** A day on which a signal rings: a bell at the top of the chart, and a line down from it. */
  | { readonly k: 'bell'; readonly day: number; readonly words?: string; readonly tone?: Tone }
  /** The price drawn in a colour where a day answers: over the line in one, under it in another. */
  | { readonly k: 'paint'; readonly tone: (day: number) => Tone | null }
  /** Straight from the price of one day to that of another, with a head at its end, in the colour of the way it went. */
  | { readonly k: 'leaps'; readonly of: readonly (readonly [from: number, to: number])[] }
  /** The way from one price to another on a day. */
  | { readonly k: 'drop'; readonly day: number; readonly from: number; readonly to: number; readonly words?: string; readonly tone?: Tone }
  /**
   * A bar for each of some days along the chart's foot; `says`: how its scale writes a number. Where some of them are below nothing they stand on a line, up in one
   * colour and down in the other. `span`: how many days a bar is for, up to its own. `parts`: stretches side by side, each with a scale and a caption of its own.
   */
  | { readonly k: 'bars'; readonly of: readonly (readonly [day: number, value: number])[]; readonly says: (v: number) => string; readonly tone?: Tone; readonly words?: string; /** The one that is meant, or those that are: the others step back. */ readonly at?: number; readonly on?: (day: number) => boolean; readonly span?: number; readonly parts?: readonly Stretch[] }
  /** A reading of its own through all days, under the price: the numbers of its scale beside it, and lines across it that have a name. */
  | { readonly k: 'gauge'; readonly id: string; readonly words: string; readonly of: ArrayLike<number>; readonly lo: number; readonly hi: number; readonly log?: boolean; readonly ticks: readonly number[]; readonly says: (v: number) => string; /** How it is told of the day under the hand. */ readonly reads: (v: number) => string; readonly lines?: readonly { readonly at: number; readonly words: string }[]; /** The last day shown, where it isn't the price's. */ readonly upto?: number; /** Another reading on the same scale, with a name of its own. */ readonly second?: { readonly of: ArrayLike<number>; readonly words: string; readonly reads: (v: number) => string }; /** Days that are flagged on the price, and get a point on this line too. */ readonly points?: readonly number[] }
  /** A line through prices of its own, day by day, which may run on where no day has closed yet. Its words stand at its end. */
  | { readonly k: 'curve'; readonly id: string; readonly of: ArrayLike<number>; readonly from: number; readonly to: number; readonly words?: string; readonly tone?: Tone; readonly dashed?: boolean }
  /** Days from their lowest price to their highest, with a tick where each closed. */
  | { readonly k: 'spans'; readonly from: number; readonly to: number }
  /** Sums side by side on a ground of their own, from a day on to the chart's right edge, and over them what is added up. They have nothing to do with the price, so its axis gives way to theirs. */
  | { readonly k: 'columns'; readonly from: number; readonly words: string; readonly of: readonly Column[]; readonly says: (v: number) => string }
  /** Days that are told apart by a sign at each: which way it went from there. */
  | { readonly k: 'signs'; readonly of: readonly { readonly day: number; readonly words: string; readonly up: boolean }[] }
  /** A hundred coins, each on the day it last moved, in profit or at a loss at a price. */
  | { readonly k: 'hundred'; readonly day: number; readonly price?: number }
  /** The coins by the price on their stickers, along the chart's right edge. */
  | { readonly k: 'stickers'; readonly day: number; readonly lo?: number; readonly hi?: number }
  /** The coins at a loss of a hundred through all days, under the price, with the number a bell rings at. */
  | { readonly k: 'strip'; readonly bell?: number }
  /** Lamps in a row over the chart: those lit, those nobody can say it of, and those that are out. */
  | { readonly k: 'lamps'; readonly lit: readonly string[]; readonly half?: readonly string[]; readonly out?: readonly string[] }
  /** A few words in the chart's corner. */
  | { readonly k: 'note'; readonly words: string };

/** What the chart shows. */
export interface Scene {
  /** The days in view; past the last day there is, the paper is empty. */
  readonly from: number; readonly to: number;
  /** The last day there is. */
  readonly cut: number;
  /** Prices that have to be in view besides the days' own. */
  readonly reach?: readonly number[];
  readonly marks?: readonly Mark[];
  /** What stands under the price is what is looked at, and takes nearly half of the chart. */
  readonly tall?: boolean;
  /** Made-up weeks instead of the chart: closes that nobody ever paid, the first one 100. */
  readonly made?: { readonly closes: readonly number[]; readonly words: string };
  /** Ten made-up coins instead of the chart, each as high as the price on its sticker, and the price the last one went for; `told`: with what they come to by the one and by the other. */
  readonly ten?: { readonly stickers: readonly number[]; readonly last: number; readonly told?: boolean };
  /** Ten made-up machines instead of the chart, each a bar as high as what a coin costs its owner, the dearest last; so many of them are switched off, from the last one on. Across them the price, or what a coin is to cost. */
  readonly miners?: { readonly costs: readonly number[]; readonly off: number; readonly price?: number; readonly goal?: number };
  /** A price made up for a question that climbs by the same share every day, so many times a year, and the average of its last few days beside twice that of its last many. */
  readonly climb?: { readonly times: number; readonly short: number; readonly long: number };
  /** Every pair of two lengths as a point on a field instead of the chart, and which of them are lit: those that rang at the three great highs alone, or of these the ones that rang at the next one too. */
  readonly field?: { readonly lit: 'none' | 'fits' | 'next'; readonly mine?: readonly [number, number]; readonly known?: boolean };
  /** A day without its date and price: the year or two before it, in multiples of its own price, and a year of empty paper after it. */
  readonly blind?: Blind;
}
/** A sum, from its foot up; what it is the sum of stands under it. `ask`: nobody has said yet how much it is. */
export interface Column { readonly words: string; readonly of: readonly Slice[]; readonly ask?: boolean }
/** `gone`: only its outline, for what isn't there any more; `fresh`: it comes while the rest stands there already. */
export interface Slice { readonly value: number; readonly tone?: Tone; readonly words?: string; readonly gone?: boolean; readonly fresh?: boolean }
export interface Stretch { readonly from: number; readonly to: number; readonly words?: string }
export interface Blind {
  readonly day: number;
  /** Shown without the price line, for somebody who recognised the first day. */
  readonly bare?: boolean;
  /** The cover has been lifted: the year after, its dates and prices. */
  readonly open?: boolean;
  /** Edges set before, drawn pale; and those just set, once the cover is off. */
  readonly pale?: Edges; readonly set?: Edges;
  /** The years after many days at once, instead of one. */
  readonly years?: readonly (readonly number[])[];
  /** Nothing before the day: its years after alone. */
  readonly after?: boolean;
}

/** How a question is answered. */
export type Control =
  /** A hundred coins, to be coloured. Some may be known already; a mark says what it was on another day. */
  | { readonly do: 'coins'; readonly locked?: { readonly n: number; readonly tone: 'loss' | 'profit' }; readonly mark?: { readonly at: number; readonly words: string }; readonly most?: number; /** What is counted, where it isn’t the coins at a loss: as it is chosen, and as it is. `dots`: these hundred aren’t coins but days, pairs or signals. */ readonly of?: { readonly says: (n: number) => string; readonly is: (n: number) => string; readonly dots?: true } }
  | { readonly do: 'bar'; readonly min: number; readonly max: number; readonly says: (n: number) => string; readonly start?: number; readonly marks?: readonly { readonly at: number; readonly words: string }[]; readonly live?: (n: number, c: Ctx) => Scene }
  | { readonly do: 'day'; readonly from: number; readonly to: number; readonly none?: boolean; readonly snap?: (day: number) => number; readonly says?: (day: number) => string; /** The chart ends before these days, so the hand shows none of their prices. */ readonly blind?: true }
  | { readonly do: 'price'; readonly lo: number; readonly hi: number; readonly says?: (price: number) => string; readonly live?: (price: number, c: Ctx) => Scene; /** Dragged until it is done: the answer comes of itself. */ readonly until?: (price: number) => boolean; readonly start?: number; /** The day whose price it is: there it is taken hold of. */ readonly on?: number; /** Where the line catches on something, as it comes near. */ readonly snap?: (price: number) => number }
  /** So many days that chance picks: nobody chooses them, and a key says when it is enough. */
  | { readonly do: 'draw'; readonly from: number; readonly to: number; readonly n: number; readonly words: string; readonly none: string }
  | { readonly do: 'keys'; readonly keys: readonly { readonly key: string; readonly words: string }[] }
  /** Days on the chart to choose one from, or several. */
  | { readonly do: 'pick'; readonly of: readonly Pick[]; readonly many?: boolean }
  /** Years to colour, as many as somebody likes or exactly so many; the colour is the marks' own. */
  | { readonly do: 'years'; readonly years: readonly number[]; readonly choose?: number; readonly tone?: Tone; readonly live: (ids: readonly string[], c: Ctx) => Scene }
  | { readonly do: 'lamps'; readonly ids: readonly string[] }
  | { readonly do: 'cards'; readonly cards: readonly Card[]; readonly choose: number; /** A key for no card at all. */ readonly none?: string; /** Over the answers of two days: which is which. */ readonly heads?: readonly [string, string] }
  /** The lowest and the highest a price may go to within a year, as multiples. */
  | { readonly do: 'edges'; readonly from: number; readonly to: number; readonly only?: 'lo' | 'hi'; /** The price that is one time, where it may be known. */ readonly dollars?: number; /** The answers that are known of the day. */ readonly cards?: readonly Card[] }
  /** Two lengths at once, as a point on a field: one across it, the other up it. The chart follows the hand. */
  | { readonly do: 'pad'; readonly a: Reach; readonly b: Reach; readonly start: readonly [number, number]; readonly reads: (a: number, b: number, c: Ctx) => string; readonly live: (a: number, b: number, c: Ctx) => Scene }
  | { readonly do: 'words'; readonly parts: readonly Part[] };
export interface Reach { readonly min: number; readonly max: number; readonly step: number; readonly words: string }
export interface Pick { readonly id: string; readonly day: number; readonly words: string; readonly tone?: Tone }
export interface Card { readonly id: CardId; readonly asks: string; /** What it says of the day, and of the second one. */ readonly says?: string; readonly second?: string }
/** A piece of the sentence a chapter is about. Those with an id can be tapped. */
export interface Part {
  readonly text: string; readonly id?: string;
  /** Goes too far; stands; or a fine point, which nobody has to find. */
  readonly far?: 'yes' | 'no' | 'fine';
  /** Why; it follows a "Yes." when the word was tapped, and stands alone when it was let pass. */
  readonly say?: string;
}

/** What an answer leads to. */
export interface Verdict {
  /** The kind of answer it was, for the tests and the printed script. */
  readonly tag: string;
  /** What the page says to it. */
  readonly say: string;
  /** The question that follows; the same one again where it is asked once more. */
  readonly next: string;
  /** What the chart shows of it. The next question then waits for a key: there is something to look at. */
  readonly look?: Scene;
  /** The number that was asked for, shown beside the guess while there is something to look at. */
  readonly truth?: number;
  /** What is remembered of it. */
  readonly keep?: Partial<Memory>;
}

export interface Question {
  /** Said before the question. It stands under the reply to the last answer. */
  readonly lead?: (c: Ctx) => string;
  readonly ask: (c: Ctx) => string;
  readonly control: (c: Ctx) => Control;
  readonly scene: (c: Ctx) => Scene;
  readonly judge: (a: Answer, c: Ctx) => Verdict;
  /** The words on the key that otherwise reads "I don't know"; empty: there is no such key. */
  readonly dk?: (c: Ctx) => string;
}

export interface Chapter {
  readonly id: ChapterId;
  /** The sentence many people believe, and in a line what the chapter is about. */
  readonly belief: () => string;
  readonly about: () => string;
  /** What has to be there before it can begin, besides the price. */
  readonly needs: Needs;
  /** Nobody can know what is asked here, so "I don't know" is as good an answer as any. */
  readonly open?: true;
  readonly first: string;
  readonly questions: Readonly<Record<string, Question>>;
  /** The sentence as it stands at the end, what else is said there, how others call it, and what it leads to. */
  readonly own: (c: Ctx) => string;
  readonly end: (c: Ctx) => string;
  readonly names: (c: Ctx) => string;
  readonly on: (c: Ctx) => string;
}

/** The question that ends a chapter leads here. */
export const END = 'end';
