import { fitsIn, type StatusBar } from './statusbar.ts';

/**
 * How many of the status bar's first buttons, from the first, show their word (pure, tested): the most for which `need(words)`, the bar's
 * width with that many words, fits in `have`; none where even the first word does not fit. Null: nothing measured (the bar is not shown, as
 * on a phone).
 */
export function leadWords(count: number, need: (words: number) => number, have: number): number | null {
  for (let words = count; words > 0; words--) {
    const width = need(words);
    if (width <= 0) return null;
    if (fitsIn(width, have)) return words;
  }
  return 0;
}

/**
 * The status bar's first buttons, Run locally and Connect AI (Karl, 2026-12-04): each a drawn mark and its word, or the mark alone where the
 * bar is too short to show the words beside every status word at its longest (`StatusBar.widest`). One decision for both, so they never trade
 * room back and forth: every word where they fit, else the last button's word goes first (Connect AI's: on the website its panel only leads to
 * Run locally), then the one before it. The order is fixed, never by which page this is: that is known only after the bar is laid out, and
 * choosing by it would move the bar. Measured when the layout changes (the window, the fonts, the theme and frame, the language, the buttons
 * beside them), never when the data does, so nothing in the bar moves while the page runs. A button without its word keeps its name as its
 * label and tip.
 */
export class StatusLeads {
  #frame = 0;
  /** Told after each measuring: how wide the bar's buttons are is settled then (status-led.ts). */
  onFit: () => void = () => {};

  constructor(private bar: StatusBar, private leads: readonly HTMLElement[]) {
    leads.forEach((lead, i) => { lead.dataset.lead = String(i); });
    const refit = (): void => { if (this.#frame) return; this.#frame = requestAnimationFrame(() => { this.#frame = 0; this.fit(); }); };
    addEventListener('resize', refit);
    void document.fonts?.ready.then(refit);
    new MutationObserver(refit).observe(document.documentElement, { attributes: true, attributeFilter: ['data-frame', 'data-theme', 'data-design', 'data-led', 'data-finish', 'data-bar', 'data-layout', 'lang'] });
    // The buttons beside them (a theme's name, the units) change the room left; their own change comes back here and finds the same answer.
    new ResizeObserver(refit).observe(bar.controls);
  }

  fit(): void { this.#words(); this.onFit(); }
  #words(): void {
    if (!this.leads.some(lead => lead.isConnected)) return;
    const words = leadWords(this.leads.length, shown => {
      const controls = this.bar.controls.cloneNode(true) as HTMLElement;
      this.leads.forEach((_lead, i) => controls.querySelector(`[data-lead="${i}"]`)?.classList.toggle('glyph', i >= shown));
      return this.bar.widest(controls);
    }, this.bar.root.getBoundingClientRect().width);
    if (words !== null) this.leads.forEach((lead, i) => lead.classList.toggle('glyph', i >= words));
  }
}
