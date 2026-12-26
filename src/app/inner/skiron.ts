import './skiron.css';
import { compactBar, isPhone } from '../device.ts';
import { setHidden } from '../dom.ts';
import { questionButton } from '../help.ts';
import { t } from '../i18n.ts';
import type { LabelBoard } from '../labels.ts';
import type { LegendBlock } from '../positions/legend.ts';
import { pageNow, replaying } from '../replay/clock.ts';
import { paletteOf } from '../theme.ts';
import type { Bounds } from '../view.ts';
import { SKIRON_HOLDS, type SkironMap } from './files.ts';
import type { InnerEnv } from './live.ts';
import { BLOCK_GAP, BLOCK_GAP_PHONE, BLOCK_W, BLOCK_W_PHONE, SkironBlock } from './skiron-block.ts';
import { SKIRON, type SkironOnChart, type SkironRead } from './skiron-chart.ts';
import { skironLegend } from './skiron-legend.ts';
import { mapDays, skironAge } from './skiron-map.ts';
import { createSkironToggle, type SkironToggle } from './skiron-toggle.ts';
import { barSpot, blockCard, legendWords, pastSpot, type LegendWords, type SkironNow } from './skiron-words.ts';

/**
 * Skiron on the live chart, for the members whose plan opens it (live.ts loads this with their pass): the block of the next hour right of the newest
 * candle, its line in the legend and its button. In replay the block holds the map that was saved for the hour shown. It draws in the chart's own
 * frames through one hook (heat-pane.ts `skiron`), so nothing of it is worked out while the chart is not drawn.
 */
export function startSkiron(env: InnerEnv): void { new Skiron(env); }

/** The choice is this browser's: on until it is switched off. */
const KEPT = 'hlm-skiron-v1';
export function readOn(raw: string | null): boolean { try { return (JSON.parse(raw ?? '{}') as { on?: unknown } | null)?.on !== false; } catch { return true; } }
const kept = (): boolean => { try { return readOn(localStorage.getItem(KEPT)); } catch { return true; } };
/** The feeds answer every question by the pass, read and checked anew, and a frame asks many times over: an answer holds this long, ms, or until there is news. */
const HELD_MS = 250;
const HOUR = SKIRON_HOLDS, WIDE = { w: BLOCK_W, gap: BLOCK_GAP }, NARROW = { w: BLOCK_W_PHONE, gap: BLOCK_GAP_PHONE };

/** What the feeds said last, at `at`; `wanted`: the block has asked for what is newer since. */
interface Said { readonly open: boolean; readonly now: SkironNow; readonly at: number; wanted: boolean }

class Skiron implements SkironOnChart {
  #on = kept(); readonly #block = new SkironBlock(); readonly #toggle: SkironToggle; readonly #why = questionButton(SKIRON);
  /** When the chart last asked for the block: the map is kept fresh while it does. */
  #asked = -Infinity;
  /** What the last frame had, a map by its moment: a read that brings the same one asks for no other frame. */
  #drew: number | string | null = null;
  #said: Said | null = null; #words: { readonly of: SkironNow; readonly words: LegendWords } | null = null;

  constructor(private readonly env: InnerEnv) {
    const { feeds, heat } = env;
    this.#toggle = createSkironToggle({ on: () => this.#on, set: on => { this.#turn(on); } });
    this.#why.classList.add('skiron-why'); this.#why.hidden = true; this.#why.onclick = () => { this.#toggle.open(this.#why); };
    heat.root.append(this.#why); heat.legendRows.push((ctx, room) => this.#legend(ctx, room));
    feeds.skiron.listen(() => { this.#said = null; const s = this.#now(); if ((s.map?.t ?? s.state) !== this.#drew) heat.invalidate(); });
    feeds.maps.listen(() => { this.#said = null; if (replaying()) heat.invalidate(); });
    feeds.demand('skiron', () => performance.now() - this.#asked < 10_000);
    env.passed(() => { this.#offer(); }); env.place('skiron', this.#toggle.root); this.#offer();
  }

  #turn(on: boolean): void {
    this.#on = on; try { localStorage.setItem(KEPT, JSON.stringify({ on })); } catch { /* storage unavailable */ }
    this.#toggle.sync(); this.env.heat.invalidate();
  }
  show(): void { if (!this.#on) this.#turn(true); }

  /** There for as long as a pass opens it: the hook and what is held go with it. */
  #offer(): void {
    const { feeds, heat } = this.env, open = feeds.open; this.#said = null;
    if (open === (heat.skiron !== null)) return;
    heat.skiron = open ? this : null; this.#toggle.sync();
    if (!open) { this.#block.rest(); setHidden(this.#why, true); }
    heat.invalidate();
  }
  get #shown(): boolean { return this.#ask().open && this.#on; }

  #ask(): Said {
    const at = performance.now(), said = this.#said, was = said?.now, now = pageNow(), since = was ? now - was.now : -1, then = replaying();
    // By the page's own clock too: no longer than the map's hour, and in replay for its very moment, for a jump to another hour is another question.
    const holds = was?.then === then && (then ? since === 0 : since >= 0 && since < HELD_MS && !(was.map && now >= was.map.t + HOUR));
    return said && holds && at - said.at < HELD_MS ? said : this.#said = { open: this.env.feeds.open, now: this.#find(), at, wanted: false };
  }
  #now(): SkironNow { return this.#ask().now; }
  /** The map of the hour ahead at the page's moment, or why there is none. In replay the one that was saved for that hour, or the hour before in the minutes until it was. */
  #find(): SkironNow {
    const { skiron, maps } = this.env.feeds, now = pageNow();
    if (!replaying()) {
      const map = skiron.value; if (map && skironAge(map, now) !== 'gone') return { state: 'ready', map, now, then: false };
      return { state: skiron.state === 'loading' ? 'loading' : skiron.state === 'failed' ? 'lost' : 'none', map: null, now, then: false };
    }
    const days = mapDays(now - HOUR, now + 1, now + 1); let map: SkironMap | null = null;
    for (const day of days) for (const m of maps.get(day)?.maps ?? []) if (m.t <= now && now < m.t + HOUR) map = m;
    const states = map ? [] : days.map(day => maps.state(day));
    return { state: map ? 'ready' : states.includes('loading') ? 'loading' : states.includes('failed') ? 'lost' : 'none', map, now, then: true };
  }

  block(phone: boolean): { w: number; gap: number } | null {
    if (!this.#shown) return null;
    const { skiron, maps } = this.env.feeds, said = this.#ask(), { now, then } = said.now; if (!then) this.#asked = performance.now();
    if (!said.wanted) { said.wanted = true; if (then) maps.want(mapDays(now - HOUR, now + 1, now + 1)); else skiron.want(); }
    const s = this.#now(); this.#drew = s.map?.t ?? s.state;
    return s.map || s.state === 'loading' ? phone ? NARROW : WIDE : null;
  }
  paintBlock(ctx: CanvasRenderingContext2D, o: { x0: number; x1: number; pw: number; ph: number; under: number | null; view: Bounds; board: LabelBoard }): void {
    const s = this.#now(), { x0, x1, pw, ph, under, view, board } = o;
    this.#block.paint(ctx, { map: s.map, now: s.then && s.map ? s.map.t : s.now, name: s.then ? t('That hour') : t('Next hour'), x0, x1, pw, ph, under, frame: document.documentElement.dataset.frame,
      yOf: price => (1 - (price - view.p0) / (view.p1 - view.p0)) * ph, palette: paletteOf(this.env.store.state.theme), board });
  }

  ahead(_price: number, y: number): SkironRead | null {
    const at = this.#block.at(y), s = this.#now(); if (!at) return null;
    const p = paletteOf(this.env.store.state.theme), lines = blockCard(at.map, 'bar' in at ? barSpot(at.bar) : pastSpot(at.map, at.past), s);
    return { lines, light: ctx => { if ('bar' in at) this.#block.light(ctx, at.y0, at.y1, p); } };
  }

  #legend(ctx: CanvasRenderingContext2D, room: number): LegendBlock | null {
    if (!this.#shown) { setHidden(this.#why, true); return null; }
    const canvas = ctx.canvas, touch = isPhone() || compactBar(), now = this.#now(); if (this.#words?.of !== now) this.#words = { of: now, words: legendWords(now) };
    return skironLegend(ctx, { room, palette: paletteOf(this.env.store.state.theme), words: this.#words.words, why: touch ? null : (x, y) => {
      // A page element over the canvas, in the pane's own pixels: the drawing's origin is the plot's corner, moved down where the legend stands under the tools.
      const m = ctx.getTransform(), left = `${Math.round(canvas.offsetLeft + m.e / m.a + x)}px`, top = `${Math.round(canvas.offsetTop + m.f / m.d + y - 8)}px`, style = this.#why.style;
      if (style.left !== left) style.left = left; if (style.top !== top) style.top = top; setHidden(this.#why, false);
    } });
  }
}
