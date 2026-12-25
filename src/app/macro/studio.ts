import { t, tc } from '../i18n.ts';
import { el, setHidden } from '../dom.ts';
import type { StudioMini, StudioTell, StudioView } from '../look-view.ts';
import type { Palette } from '../theme.ts';
import { MacroBar } from './bar.ts';
import { MacroChart } from './chart.ts';
import { CompassKey } from './compass-key.ts';
import { AllKey } from './together-key.ts';
import { TOGETHER } from './together.ts';
import { BACKS, FACES, GAUGE_LOOK, KINDS, LIGHTS, earlierName, gauge, lampInks, sameGaugeLook, turnGauge, type GaugeBack, type GaugeFace, type GaugeKind, type GaugeLight, type GaugeLook, type GaugeSize, type Reading } from './meter.ts';
import type { MacroPage } from './page.ts';

/**
 * The Macro view's part of the Design Studio (look-view.ts): how its gauges look. What is pointed at shows at once on the bar itself, which stands
 * clear over the Studio, on the small picture of the view, and on three large gauges there, one at each state a gauge has, so the light on trial
 * is seen on a day when nothing is lit too. It is kept with the view's other settings when the Studio applies.
 */
const KIND: Readonly<Record<GaugeKind, { name(): string; says(): string }>> = {
  window: { name: () => t('Meter'), says: () => t('A lit window, as on a mixing desk: the needle tip moves from the lowest so far on the left to the highest on the right.') },
  half: { name: () => t('Half dial'), says: () => t('A needle in an arc, like a speedometer: straight up means half of all days before were lower.') },
  lights: { name: () => t('Row of lamps'), says: () => t('Eight lamps: the higher the reading, the more light up. They only show colour at either end.') },
  scale: { name: () => t('Radio scale'), says: () => t('A needle that slides along a straight scale, as on an old radio.') },
  number: { name: () => t('Number'), says: () => t('How many out of a hundred days before were lower, with a small scale below.') },
  year: { name: () => t('Past year'), says: () => t('How it moved over the last twelve months. The two dashed lines mark where its highest and lowest 5 % begin.') },
};
const LIGHT: Readonly<Record<GaugeLight, { name(): string; says(): string }>> = {
  amber: { name: () => t('Amber'), says: () => t('The warm light of an old meter.') }, green: { name: () => t('Green'), says: () => t('The green of a laboratory instrument.') }, cyan: { name: () => t('Cyan'), says: () => t('The cold blue of a hi-fi display.') },
  theme: { name: () => t('Theme'), says: () => t('The colour your theme uses for selected items.') },
  two: { name: () => tc('Two', 'two colours of light'), says: () => t('Two colours: amber when a reading says the price is high, cyan when it says low, and neither when it says nothing about the price.') },
};
const FACE: Readonly<Record<GaugeFace, { name(): string; says(): string }>> = {
  theme: { name: () => t('Theme'), says: () => t('The face uses your theme’s background.') }, paper: { name: () => t('Paper'), says: () => t('A paper face with brown print, on any theme.') }, black: { name: () => t('Black'), says: () => t('A black face with white print, on any theme.') },
};
const BACK: Readonly<Record<GaugeBack, () => string>> = { 0: () => t('Off'), 7: () => t('1 week'), 28: () => t('4 weeks'), 365: () => t('1 year') };

/** A made-up reading at each of a gauge's three states, with a past, for the pictures here: they show the gauge and say nothing of today. */
export type Specimen = 'low' | 'mid' | 'high';
export function specimen(at: Specimen): (back: number) => Reading {
  const high = (back: number): number => 0.975 - 0.55 * (1 - Math.exp(-back / 60)) + 0.06 * Math.sin(back / 21), mid = (back: number): number => 0.47 + 0.24 * Math.sin(back / 52);
  return back => ({ place: Math.min(0.99, Math.max(0.01, at === 'mid' ? mid(back) : at === 'high' ? high(back) : 1 - high(back))), early: false, ready: true });
}
const shows = (look: GaugeLook, size: GaugeSize, at: Specimen): SVGElement => { const g = gauge(look, size, 1); turnGauge(g, specimen(at)); return g; };

interface Row<V> { readonly root: HTMLElement; readonly keys: ReadonlyMap<V, HTMLButtonElement>; readonly said: HTMLElement }

export class MacroStudio implements StudioView {
  readonly word = t('Macro');
  readonly mini: MiniMacro;
  readonly #kept: GaugeLook; #chosen: GaugeLook; #tried: Partial<GaugeLook> | null = null; #comparing = false; #tell: StudioTell | null = null;
  #kinds: Row<GaugeKind> | null = null; #lights: Row<GaugeLight> | null = null; #faces: Row<GaugeFace> | null = null; #backs: Row<GaugeBack> | null = null; #again: HTMLButtonElement | null = null;

  constructor(private page: MacroPage) { this.#kept = this.#chosen = page.settings.state.gauge; this.mini = new MiniMacro(page, () => this.look); }

  get bar(): HTMLElement { return this.page.bar.root; }
  get more(): StudioView['more'] {
    return { label: t('Choose the indicators…'), applies: t('Apply & choose the indicators…'), tip: t('See all indicators and choose which ones appear in the bar'), run: () => this.page.showCatalogue() };
  }
  /** The look shown now: the one kept while the two are compared, else the one chosen with what is pointed at. */
  get look(): GaugeLook { return this.#comparing ? this.#kept : { ...this.#chosen, ...this.#tried }; }

  dirty(): boolean { return !sameGaugeLook(this.#chosen, this.#kept); }
  modified(): boolean { return !sameGaugeLook(this.#chosen, GAUGE_LOOK); }
  compare(on: boolean): void { if (on !== this.#comparing) { this.#comparing = on; this.#show(); } }
  reset(): void { this.#tried = null; this.#chosen = GAUGE_LOOK; this.#show(); }
  close(keep: boolean): void { if (keep) this.page.settings.set({ gauge: this.#chosen }); this.page.tryLook(null); this.page.bar.fit(); }

  build(tell: StudioTell): HTMLElement {
    this.#tell = tell;
    const kinds = this.#kinds = this.#row('kind', t('Gauges'), KINDS, k => KIND[k].name(), k => KIND[k].says(), (k, name) => { const b = el('button', { type: 'button', class: 'ls-glass-tile mc-kind' }, el('span', { class: 'mc-kind-pic', ariaHidden: 'true' }), el('span', { class: 'ls-glass-tile-label', textContent: name })); b.dataset.kind = k; return b; });
    const lights = this.#lights = this.#row('light', tc('Light', 'the light of a gauge'), LIGHTS, l => LIGHT[l].name(), l => LIGHT[l].says(), (l, name) => { const b = el('button', { type: 'button' }, el('i', { class: 'mc-lamp', ariaHidden: 'true' }), el('span', { class: 'ls-seg-label', textContent: name })); b.dataset.light = l; return b; });
    const word = <V>(v: V, name: string): HTMLButtonElement => { const b = el('button', { type: 'button', textContent: name }); b.dataset.value = String(v); return b; };
    const faces = this.#faces = this.#row('face', tc('Face', 'the face of a gauge'), FACES, f => FACE[f].name(), f => FACE[f].says(), word);
    const backs = this.#backs = this.#row('back', t('Faint mark'), BACKS, b => BACK[b](), b => b ? `${earlierName(b)}: ${t('a faint mark shows where the reading was then, so you see which way it moved.')}` : t('Only where the reading is now.'), word);
    const again = this.#again = el('button', { type: 'button', class: 'ls-glass-reset', textContent: t('Reset to default'), tip: t('Back to the lit window in amber'), hidden: true }); again.onclick = () => this.#choose(GAUGE_LOOK);
    kinds.root.querySelector('.ls-anat-head')!.append(again);
    const box = (cls: string, ...parts: HTMLElement[]): HTMLElement => el('section', { class: `ls-sec ls-surface-section ${cls}` }, ...parts), say = (textContent: string): HTMLElement => el('div', { class: 'ls-waves-desc', textContent });
    const root = el('div', { class: 'mc-studio' }, box('mc-studio-kinds', kinds.root), box('', lights.root, say(t('A gauge lights up when its reading is in its highest or lowest 5 % of days so far.'))), box('', faces.root), box('', backs.root));
    this.#show(false); return root;
  }

  /** One choice: its name, what is shown now, and a key for each way there is. Pointed at or come to by keyboard a key is tried; pressed it is chosen. */
  #row<K extends keyof GaugeLook>(key: K, title: string, all: readonly GaugeLook[K][], name: (v: GaugeLook[K]) => string, says: (v: GaugeLook[K]) => string, make: (v: GaugeLook[K], name: string) => HTMLButtonElement): Row<GaugeLook[K]> {
    const keys = new Map<GaugeLook[K], HTMLButtonElement>(), said = el('span', { class: 'ls-anat-val' }), box = el('div', { class: 'seg plain ls-seg', role: 'group', ariaLabel: title }); if (key === 'kind') box.className = 'mc-kinds'; box.dataset.count = String(all.length); box.dataset.gauge = key;
    const attempt = (v: GaugeLook[K] | null): void => { this.#tried = v === null ? null : { [key]: v } as Partial<GaugeLook>; this.#tell?.say(v === null ? null : `${name(v)} — ${says(v)}`); this.#show(); };
    for (const v of all) {
      const b = make(v, name(v)); keys.set(v, b); box.append(b);
      b.onpointerenter = e => { if (e.pointerType !== 'touch') attempt(v); }; b.onfocus = () => attempt(v);
      b.onblur = e => { if (!box.contains(e.relatedTarget as Node | null)) attempt(null); }; b.onclick = () => this.#choose({ [key]: v } as Partial<GaugeLook>);
    }
    box.onpointerleave = () => attempt(null);
    return { root: el('div', { class: 'ls-anat-row' }, el('div', { class: 'ls-anat-head' }, el('span', { class: 'ls-anat-k', textContent: title }), said), box), keys, said };
  }
  #choose(part: Partial<GaugeLook>): void { this.#tried = null; this.#chosen = { ...this.#chosen, ...part }; this.#comparing = false; this.#show(false); this.#tell?.changed(true); }

  /** Put the look on trial on the bar, on the small picture and in the tab. */
  #show(tell = true): void {
    const { look } = this, set = <K extends keyof GaugeLook>(row: Row<GaugeLook[K]> | null, key: K, name: string): void => {
      if (!row) return; row.said.textContent = name; row.said.dataset.custom = this.#chosen[key] === GAUGE_LOOK[key] ? '0' : '1';
      for (const [v, b] of row.keys) { const staged = this.#chosen[key] === v; b.classList.toggle('on', look[key] === v); b.dataset.staged = staged ? '1' : '0'; b.setAttribute('aria-pressed', String(staged)); }
    };
    this.page.tryLook(look); this.mini.turn();
    set(this.#kinds, 'kind', KIND[look.kind].name()); set(this.#lights, 'light', LIGHT[look.light].name()); set(this.#faces, 'face', FACE[look.face].name()); set(this.#backs, 'back', look.kind === 'year' ? t('Shown by the line') : BACK[look.back]());
    for (const [kind, b] of this.#kinds?.keys ?? []) b.querySelector('.mc-kind-pic')!.replaceChildren(shows({ ...look, kind }, 'card', 'high'));
    const inks = lampInks('two', this.page.palette); for (const [l, b] of this.#lights?.keys ?? []) { const lamp = b.querySelector<HTMLElement>('.mc-lamp')!; lamp.style.background = l === 'two' ? `linear-gradient(90deg, ${inks.high} 50%, ${inks.low} 50%)` : lampInks(l, this.page.palette).high; }
    // A year's line shows where the reading was by itself.
    this.#backs?.root.classList.toggle('idle', look.kind === 'year'); setHidden(this.#again, !this.modified());
    if (tell) this.#tell?.changed(false);
  }
}

/**
 * The view, small, on the Studio's stage: its bar with the person's own instruments as they read now, its chart as it stands, and over that three
 * large gauges. All of it is the view's own code in the miniature's own colours, and nothing on it answers.
 */
export class MiniMacro implements StudioMini {
  readonly root = el('div', { class: 'mc-mini', ariaHidden: 'true' });
  readonly glass: StudioMini['glass'];
  #p: Palette; readonly #bar: MacroBar; readonly #chart: MacroChart; readonly #compass: CompassKey | null; readonly #three = el('div', { class: 'mc-three' }); readonly #foot = el('p', {}); #worn = ''; #fitting = 0; #gone = false;
  constructor(private page: MacroPage, private look: () => GaugeLook) {
    const still = (): void => {}, palette = (): Palette => this.#p, s = (): MacroPage['settings']['state'] => page.settings.state; this.#p = page.palette; this.root.inert = true;
    const compass = this.#compass = page.compass.offered ? new CompassKey(page.compass, palette, look, still) : null, all = new AllKey({ look, on: back => page.allOn(back), drawn: () => s().on.includes(TOGETHER), toggle: still, about: still, dayWords: () => '' });
    this.#bar = new MacroBar({
      state: s, set: still, palette, coin: () => page.coin, setCoin: still, knob: () => el('span'), span: still, spanNow: () => page.spanNow(), reading: (id, back) => page.reading(id, back), look, dayWords: () => '', hover: still, sayAll: still, open: still, catalogue: still, toggleReplay: still, replaying: () => page.replaying,
      valueFold: () => false, foldMenu: still, costMenu: still, marksMenu: still, magnetMenu: still, toggleDraw: still, drawing: () => page.drawing.out, myData: still, guide: still, course: still, shoot: still, plus: () => null, appearance: still, compass: () => compass?.button ?? null, compassOwn: () => page.compass.state !== 'locked', turnCompass: () => compass?.turn(), compassCard: still, all: () => page.coin === 'BTC' ? all.button : null, turnAll: () => all.turn(),
    });
    this.#chart = new MacroChart({ palette, candles: () => page.candlesIn(this.#p), title: () => `${page.coin}/USD`, paintDrawings: () => [], paintEditing: still });
    const panel = el('div', { class: 'panel mc-mini-card' }, el('div', { class: 'panel-head' }, el('h3', { textContent: t('What a gauge says') })), el('div', { class: 'panel-body' }, this.#three, this.#foot));
    this.root.append(this.#bar.root, el('div', { class: 'mc-mini-stage' }, this.#chart.root, panel)); this.glass = { bar: this.#bar.root, panel, map: this.#chart.base }; this.turn();
  }
  wear(p: Palette): void {
    this.#p = p; const worn = `${p.bg}|${p.text}|${p.ui}|${p.bid}|${p.ask}|${p.dark}`; if (worn !== this.#worn) { this.#worn = worn; this.page.mirror(this.#chart, p); }
    // A design's keys may be wider or narrower: what still fits on one line is seen once they have it.
    this.#bar.needles(); cancelAnimationFrame(this.#fitting); this.#fitting = requestAnimationFrame(() => { if (!this.#gone) this.#bar.fit(); });
  }
  /** The gauges in the look on trial, turned to what they show. */
  turn(): void {
    const look = this.look(), of = (at: Specimen, words: string): HTMLElement => el('figure', { class: 'mc-one-of' }, shows(look, 'large', at) as unknown as Node, el('figcaption', { textContent: words })); this.#bar.sync();
    this.#three.replaceChildren(of('low', t('in its lowest 5 % of days')), of('mid', t('in between')), of('high', t('in its highest 5 % of days')));
    this.#foot.textContent = look.kind === 'year' ? t('The line: its last twelve months') : look.back ? t('The faint mark: {when}', { when: earlierName(look.back).toLocaleLowerCase() }) : ''; setHidden(this.#foot, !this.#foot.textContent);
  }
  focus(on: boolean): void { this.#bar.root.querySelector('.mc-inst')?.classList.toggle('ls-sim-focus', on); }
  destroy(): void { this.#gone = true; cancelAnimationFrame(this.#fitting); this.#chart.done(); this.root.remove(); }
}
