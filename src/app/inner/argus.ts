import './argus.css';
import './stripe/studio.css';
import type { BarSwitch } from '../bar/editor.ts';
import { isPhone, layoutMode } from '../device.ts';
import { el, setHidden } from '../dom.ts';
import { t } from '../i18n.ts';
import { STRIPE_DEFAULT, stripeOf, type StripeStyle } from '../look.ts';
import type { MacroPage } from '../macro/page.ts';
import { parsePass, plus } from '../plus/pass.ts';
import { pageNow, replaying } from '../replay/clock.ts';
import { ArgusKey } from './argus-clock.ts';
import { arrowOf, newOf, newsAt, NEWS_SEEN_KEY, seenUpTo, stripeAt, type NoNews } from './argus-news.ts';
import { stripeTip } from './argus-news-words.ts';
import { ArgusNotice } from './argus-notice.ts';
import { ArgusLine, ArgusMarks, type MarksHost } from './argus-paint.ts';
import { ArgusPanels, type PanelHost } from './argus-panel.ts';
import { argusNow, knownAt, nextMinute, placeOf, sameList, ServiceClock, type Known } from './argus-state.ts';
import { ArgusStripe } from './argus-stripe.ts';
import { stripeTexts, stripeWords } from './argus-stripe-words.ts';
import { ARGUS, legendWords, type Says } from './argus-words.ts';
import type { ArgusFile, ArgusNews, ArgusWarning, NewsFile } from './files.ts';
import type { InnerEnv } from './live.ts';
import type { Inks } from './stripe/kit.ts';
import { inksOf, StripePainter } from './stripe/painter.ts';
import { stripePart } from './stripe/studio.ts';
import { worn } from './stripe/worn.ts';

/** Argus on the live chart. */
export function startArgus(env: InnerEnv): void { new Argus(env); }

/**
 * Its clock in the bar, its line in the legends of the Live and the Macro view, the marks of its earlier warnings, its stripe in the bottom bar, and what they
 * open. All of it is of one moment (`at`): now, by the clock the warnings are written with, or a replay's, which knows of nothing later and of no warning how
 * it ended before its hour was over.
 */
class Argus implements MarksHost, PanelHost {
  readonly notice: ArgusNotice;
  readonly #time = new ServiceClock(); readonly #line = new ArgusLine(); readonly #panels = new ArgusPanels(this); readonly #key = new ArgusKey(at => { this.#toggle(at); }); readonly #guest = el('div', { class: 'ar-line', hidden: true });
  #macro: MacroPage | null = null; #raw: ArgusFile | null = null; #file: ArgusFile | null = null; #known: Known | null = null; #drawn: Known['list'] | null = null; #words = ''; #news: NewsFile | null = null; #timer: ReturnType<typeof setTimeout> | undefined; #away: ReturnType<typeof setInterval> | undefined;
  /** What has run in on the stripe, and up to when something happened that it does not say. */
  readonly #stripe = new ArgusStripe(at => { this.#toggle(at); }, kind => this.#inks(kind)); readonly #ran = new Set<string>(); #missed = 0;
  /** What the Design Studio, while it is open, does once the pass has ended. */
  #ended: (() => void) | null = null;

  constructor(private env: InnerEnv) {
    const { feeds, heat, store, led } = env, marks = new ArgusMarks(this), again = (): void => { this.refresh(); };
    this.notice = new ArgusNotice(env.alerts, () => feeds.open); this.notice.onChange = again;
    heat.edgeMarks = marks; heat.legendRows.push((ctx, room) => this.#line.block(ctx, room, marks.palette(store.state.theme), this.#words)); env.macro(page => { this.#macro = page; page.guestLine.append(this.#guest); page.tell(() => { this.#sayInMacro(); }); this.#sayInMacro(); });
    feeds.argus.listen(again); env.passed(again); store.subscribe((_, changed) => { if (changed.has('theme') || changed.has('look') || changed.has('material')) { this.#wear(stripeOf(store.state.look), false); this.#stripe.recolour(); } if (changed.has('replay') || changed.has('timeZone')) this.refresh(); }); document.addEventListener('visibilitychange', () => { if (!document.hidden) this.refresh(); });
    led.root.append(this.#stripe.root); this.#wear(stripeOf(store.state.look), false); env.studioPart(tell => layoutMode() === 'desktop' ? stripePart(tell, { bar: led.root, stands: () => led.shown ? 'shown' : led.fits ? 'off' : 'narrow', wear: (kind, plays) => { this.#wear(kind ?? stripeOf(store.state.look), plays); }, ended: then => { this.#ended = then; } }) : null);
    env.passed(() => { if (!feeds.open) this.#ended?.(); }); led.listen(() => { this.#stripe.resize(); this.refresh(); }); this.#stripe.resize(); env.barSwitch(() => this.stripeSwitch()); feeds.news.listen(again); window.addEventListener('storage', e => { if (e.key === NEWS_SEEN_KEY) this.refresh(); });
    this.refresh(); env.place('argus', this.#key.root); feeds.demand('argus', () => true); feeds.demand('news', () => led.shown || this.#panels.listed);
  }

  /** Its panel. Without the stripe nothing has asked for the news until now. */
  #toggle(at: HTMLElement): void { this.#panels.toggle(at); if (this.#panels.listed) this.env.feeds.tick(); }
  /** The moment shown. */
  at(): number { const now = this.#time.now(); return replaying() ? Math.min(pageNow(), now) : now; }
  /** The file as it was last read, with the same list as long as that says the same: what was worked out from it stands. */
  #read(): ArgusFile | null {
    const { feeds } = this.env, raw = feeds.argus.value; if (raw === this.#raw) return this.#file; this.#raw = raw; const held = this.#file;
    if (raw) this.#time.told(raw.checked, skewOf(feeds.reader.pass())); this.#file = raw && held && sameList(raw.warnings, held.warnings) ? { ...raw, warnings: held.warnings } : raw;
    if (this.#file?.warnings !== held?.warnings) this.env.heat.invalidate(); return this.#file;
  }
  says(): Says | null {
    const { feeds } = this.env, file = this.#read(); if (!feeds.open) return null; if (replaying()) return 'replay';
    return file ? argusNow(file, this.at()) : feeds.argus.state === 'absent' || feeds.argus.state === 'failed' ? 'missing' : 'loading';
  }
  /** Of the file as `refresh` last found it, which is told of every change: the marks ask with every frame, and reading the pass each time took longer than drawing them. */
  known(): Known | null {
    const file = this.#file, at = this.at(), k = this.#known; if (!file) return null;
    return k && k.all === file.warnings && k.from <= at && at < k.until ? k : this.#known = knownAt(file, at);
  }

  /** Say it anew wherever it is said. The minutes run on by themselves only while a warning does or the stripe counts them, in a tab that is seen. */
  refresh(): void {
    const says = this.says(), words = says ? legendWords(says) : ''; if (says) this.#key.say(says);
    if (words !== this.#words) { this.#words = words; this.#guest.textContent = words; this.#sayInMacro(); this.env.heat.invalidateHover(); }
    this.#panels.sync(); if (this.#file) this.notice.look(this.#file.warnings, this.#time.now());
    const wait = Math.min(says && typeof says === 'object' && says.running.length ? nextMinute(says, this.at()) : Infinity, says && this.env.led.shown ? this.#onStripe(says) : Infinity);
    clearTimeout(this.#timer); if (wait < Infinity && !document.hidden) this.#timer = setTimeout(() => { this.refresh(); }, wait + 20);
    // A tab out of sight asks for nothing (feeds.ts), but for one whose notice is on.
    const away = this.notice.on && says !== null; if (away === (this.#away !== undefined)) return; clearInterval(this.#away); this.#away = away ? setInterval(() => { if (document.hidden && this.env.feeds.open) this.env.feeds.argus.want(); }, 5_000) : undefined;
  }

  /** In the Macro view it is said over Bitcoin's days up to today: another coin's chart, or one cut at a day of the past, has nothing to do with the coming hour. */
  #sayInMacro(): void { const page = this.#macro; setHidden(this.#guest, !this.#words || !page || page.coin !== 'BTC' || page.asOf !== null); }

  // ---- the stripe in the bottom bar ----
  /** What it says now, and how long that holds by itself (ms). */
  #onStripe(says: Says): number {
    const file = this.#told(), list = this.news(), news = typeof list === 'string' ? [] : list, warnings = this.known()?.list ?? [], at = this.at(), { stands, missed, wait } = stripeAt(says, warnings, file ?? (list as NoNews), at), fresh = newOf(stands, at);
    const now = stands.what, lamp = (this.#missed = Math.max(this.#missed, missed)) > seenUpTo(kept()) && now !== 'rests'; this.#stripe.show({ words: stripeWords(stands), plain: stripeTexts(stands), arrow: now === 'news' ? arrowOf(stands.news) : null, tone: now === 'news' || now === 'warning' ? now : 'idle', lamp }, fresh !== '' && !this.#ran.has(fresh)); if (fresh) this.#ran.add(fresh);
    const told = news.at(-1) ?? null, warned = warnings.at(-1) ?? null, checked = says === 'missing' || list === 'missing' ? null : Math.min(file?.checked ?? Infinity, typeof says === 'object' ? says.checked : Infinity);
    this.#stripe.say(stripeTip(stands, says, told && warned ? told.t >= warned.t ? told : warned : told ?? warned, checked, lamp), ARGUS); return wait;
  }
  #inks(kind: StripeStyle): Inks { const { theme, look, material } = this.env.store.state; return inksOf(kind, theme, look, material); }
  /** The kind of stripe that was chosen in the Design Studio, or one tried there. The Guide's picture of it is of the same kind. */
  #wear(kind: StripeStyle, plays: boolean): void {
    const { theme, look } = this.env.store.state; this.#stripe.wear(kind, plays); this.env.led.root.classList.toggle('bare', kind === 'plain'); worn.key = `${kind}|${theme}|${look.design}`; worn.make = kind === STRIPE_DEFAULT ? null : room => new StripePainter(kind, room, this.#inks(kind));
  }
  /** Its switch, the same one in the panel and in the list of the Bar button; a phone has no such bar. */
  stripeSwitch(): BarSwitch | null {
    const { led } = this.env; if (layoutMode() !== 'desktop') return null;
    return { name: t('Argus anomalies in the bottom bar'), tip: `${t('Shows the latest anomaly. The Design Studio, under Customize, has other kinds of stripe.')} ${led.fits ? t('While the stripe is on, the recording status moves under Data.') : t('This window is too narrow for the stripe.')}`, on: led.on, set: on => { led.on = on; this.refresh(); } };
  }

  // ---- the marks (MarksHost) ----
  /** Asked for with every frame: in a replay that plays, a warning comes, or its hour ends, with no other word of it. */
  list(): readonly ArgusWarning[] | null { const list = this.known()?.list ?? null; if (list !== this.#drawn) { this.#drawn = list; queueMicrotask(() => { this.#panels.sync(); }); } return list; }
  lit(): { readonly from: number; readonly to: number; readonly card: boolean } | null { return this.#panels.lit(); }
  minute(): number | null { return this.#panels.minute(); }
  press(set: readonly ArgusWarning[], box: { left: number; right: number; top: number; bottom: number }, began: number): void { this.#panels.card(set, box, began); }

  // ---- the panel and the cards (PanelHost) ----
  since(): number { return this.#file?.since ?? 0; }
  sounds(): boolean { return this.env.store.state.sounds.on; }
  /** The list of news as it was last read; its time counts as the warnings' does. */
  #told(): NewsFile | null { const { feeds } = this.env, file = feeds.news.value; if (file && file !== this.#news) { this.#news = file; this.#time.told(file.checked, skewOf(feeds.reader.pass())); } return file; }
  news(): readonly ArgusNews[] | NoNews { const file = this.#told(), { state } = this.env.feeds.news; return file ? newsAt(file, this.at()) : state === 'absent' ? 'absent' : state === 'failed' ? 'missing' : 'loading'; }
  looked(): void { const list = this.news(), t = typeof list === 'string' ? 0 : list.at(-1)?.t ?? 0; if (t <= seenUpTo(kept())) return; try { kept()?.setItem(NEWS_SEEN_KEY, String(t)); } catch { /* the lamp stays lit */ } queueMicrotask(() => { this.refresh(); }); }
  /** On the live chart, whichever view shows, where the panel leaves it free; on a phone further right, where the key of the map's layers does not stand on its mark. */
  async go(at: number, panel: () => { readonly left: number; readonly right: number } | null): Promise<void> {
    await this.env.live(); const { heat } = this.env, { t0, t1 } = heat.view, plot = heat.plotRect(), place = isPhone() || !plot ? 0.75 : placeOf(at, this.at(), heat.view, plot, panel()); if (place !== null) heat.goTo(at - (place - 0.5) * (t1 - t0));
  }
  relight(): void { this.env.heat.invalidateHover(); }
}

function kept(): Storage | null { try { return window.localStorage; } catch { return null; } }
/** What the pass knows of this device's clock: the service's time less its own, 0 where they agree but for a moment. */
function skewOf(pass: string | null): number { const exp = parsePass(pass)?.exp, ends = plus().passEnds, off = exp !== undefined && ends !== null ? exp - ends : 0; return Math.abs(off) > 60_000 ? off : 0; }
