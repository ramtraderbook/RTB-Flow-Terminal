import type { LookSettings, LookSnapshot } from './look.ts';
import type { Palette } from './theme.ts';
import type { SurfaceMaterial } from './chrome-profile.ts';

/**
 * What another view of the page adds to the Design Studio while it shows; the Macro view's is macro/studio.ts. It has a tab of its own, the first,
 * with the choices only that view has, and a small picture of itself on the stage, which wears every theme and design that is tried. Its bar stays
 * in sight over the Studio where the window has the height for both, so what is tried there shows on the bar itself, at its true size.
 *
 * The Studio knows nothing of the view: it asks whether there is something to keep, and says when to show, keep or drop it.
 */
export interface StudioView {
  /** The view's name, on its tab and over its picture. */
  readonly word: string;
  /** The tab's content, made once for each time the Studio opens. */
  build(tell: StudioTell): HTMLElement;
  readonly mini: StudioMini;
  /** The view's bar on the page. */
  readonly bar: HTMLElement;
  /** What the Studio's foot offers in the place of the live view's "Customize top bar": as it reads, and as it reads while something chosen is still to be applied. */
  readonly more: { readonly label: string; readonly applies: string; readonly tip: string; run(): void };
  /** Whether something chosen is not kept yet, and whether what is chosen is other than it comes. */
  dirty(): boolean; modified(): boolean;
  /** Show what is kept in the place of what is chosen, for as long as the two are compared. */
  compare(on: boolean): void;
  /** Choose everything as it comes. */
  reset(): void;
  /** The Studio closes: keep what is chosen, or let go of it. */
  close(keep: boolean): void;
}

/** What the tab tells the Studio: something is tried or (`chosen`) chosen; words for the line under the stage (null: the design's own again). */
export interface StudioTell { changed(chosen: boolean): void; say(words: string | null): void }

export interface StudioMini {
  readonly root: HTMLElement;
  /** Draw it in a theme's colours; called with every design tried too, which may give its keys another size. */
  wear(p: Palette): void;
  /** Mark one of its keys as the keyboard does. */
  focus(on: boolean): void;
  /** What turns to glass with Waves: its bar and its pop-up; and the chart that shows through that one. */
  readonly glass: { readonly bar: HTMLElement; readonly panel: HTMLElement; readonly map: HTMLCanvasElement };
  destroy(): void;
}

/**
 * What some pages have and others have not, with something to choose of it in the look: a section at the top of the Customize tab, a small one in the bar of
 * the picture on the stage, and the thing itself on the page, which wears what is tried. The first one is the members' stripe (inner/stripe/studio.ts). Where
 * a page has none the Studio does not speak of it, whatever a saved look says.
 */
export interface StudioPart {
  readonly section: HTMLElement; readonly mini: HTMLElement;
  /** Where it stands in the page's bottom bar: left in sight under the Studio where the window has the height. Null where it does not stand there now. */
  readonly bar: HTMLElement | null;
  /** `shown`: what is seen now, tried or compared; `chosen`: what Apply would keep. */
  show(shown: LookSnapshot, material: SurfaceMaterial, chosen: LookSettings): void;
  /** Runs `then` once this page has it no longer. */
  ended(then: () => void): void;
  /** The Studio closes: the page's own wears what it did. What was chosen comes to it with the look, as to everything else. */
  close(): void;
}
/** What the part tells the Studio: this is tried (null: no longer), or chosen. */
export interface StudioPartTell { attempt(look: Partial<LookSettings> | null): void; choose(look: Partial<LookSettings>): void }
