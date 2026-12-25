import { t } from '../i18n.ts';
import { HoverCard } from '../hovercard.ts';
import type { InfoLine } from '../infobox.ts';
import { DAY, type Days } from './candles.ts';
import type { CostMap, LeftTable } from './data.ts';
import { changeText, coinsText, dayWords, macroPrice, shareText } from './dates.ts';
import { closesAt, mostOf, rowsIn, traceOf, weightAt, type OnDay, type Trace } from './here.ts';
import { loadLeft } from './load.ts';
import type { MacroPage } from './page.ts';

/** A coin counts as held long once it has lain still for this many days (the split the coins' cost is drawn by). */
const LONG = 150;
/**
 * Resting on a price, on the axis or on the column of what the coins cost: how many coins would be in profit there, how often it closed under it,
 * and the coins that last moved there, with the days they did lit up on the chart.
 */
export class HereCard {
  #hover: HoverCard | null = null; #left: LeftTable | null = null; #asked = false; #trace: { days: Days; cost: CostMap; is: Trace | null } | null = null; #at: { p: number; y: number } | null = null; #key = '';
  constructor(private page: MacroPage) {}

  /** The coins of each day that have not moved since, by the last day shown; null until the table has come. */
  trace(): Trace | null {
    const { days, cost } = this.page; if (!cost || !days.n) return null; if (!this.#left) { if (!this.#asked) { this.#asked = true; void loadLeft('left').then(l => { this.#left = l; this.#asked = l !== null; if (l) this.page.refresh(); }); } return null; }
    if (this.#trace?.days !== days || this.#trace.cost !== cost) this.#trace = { days, cost, is: traceOf(days, this.#left, cost) }; return this.#trace.is;
  }
  /** What is left of every day's coins, for the layer of discs. */
  everyDay(): OnDay[] { const tr = this.trace(), cost = this.page.cost; return tr && cost ? tr.days(0, cost.rows - 1) : []; }

  point(p: number | null, y: number): void {
    this.#at = p !== null && p > 0 ? { p, y } : null; if (!this.#at) { this.hide(); return; } this.#show();
  }
  hide(): void { this.#hover?.hide(); this.page.chart.hush('price', false); if (this.page.chart.glow) { this.page.chart.glow = null; this.page.chart.invalidateOver(); } this.#key = ''; }
  /** The days or the coins changed under the pointer. */
  refresh(): void { this.#key = ''; if (this.#at) this.#show(); }

  #show(): void {
    const { page } = this, { chart, days } = page, at = this.#at!; if (!days.n) return; const close = days.c[days.n - 1]!, v = chart.view, ph = chart.plotH, box = chart.over.getBoundingClientRect();
    const seen = closesAt(days, at.p), cost = page.coin === 'BTC' ? page.cost : null, holders = page.settings.state.holders, who = holders === 'old' ? 'old' : 'all', end = days.from + days.n * DAY;
    const lines: InfoLine[] = [{ text: `${macroPrice(at.p)} · ${t('{change} from the last close', { change: changeText(at.p / close - 1) })}`, bold: true }];
    if (cost) { const w = weightAt(cost, 0, 0, end, at.p); if (w.all) lines.push({ label: t('Coins in profit at this price'), text: shareText(w.under / w.all) }); }
    lines.push({ label: t('Days that closed below it'), text: shareText(seen.under) }, { label: t('First day that closed above it'), text: seen.first < 0 ? t('none') : dayWords(days.from + seen.first * DAY) });
    lines.push(...page.compass.sayAt(at.p)); let lit: OnDay[] = [];
    if (cost && holders !== 'off') {
      const [a, b] = rowsIn(cost, v.pOf(at.y + 1.5, ph), v.pOf(at.y - 1.5, ph)), w = weightAt(cost, a, b, end, at.p, who), key = `${a}|${b}|${days.n}|${who}|${!!this.#left}`, tr = this.trace();
      const lo = macroPrice(cost.price(a - 0.5)), hi = macroPrice(cost.price(b + 0.5));
      lines.push({ text: w.here > 0.5 ? t('{n} coins last moved between {lo} and {hi}, {share} of all coins.', { n: coinsText(w.here), lo, hi, share: shareText(w.here / w.all) }) : t('No coins last moved between {lo} and {hi}.', { lo, hi }), rule: true, wrap: true });
      if (tr && w.here > 0.5) {
        lit = tr.days(a, b); if (who === 'old') lit = lit.filter(q => q.day <= days.n - LONG); const top = mostOf(lit);
        if (top) { const about = `${Math.max(5, Math.round(top.share * 20) * 5)} %`, day = (i: number): string => dayWords(days.from + i * DAY); lines.push({ text: top.from === top.to ? t('About {share} of them on {day}.', { share: about, day: day(top.from) }) : t('About {share} of them from {from} to {to}.', { share: about, from: day(top.from), to: day(top.to) }), color: 'muted', wrap: true }); }
      }
      if (key !== this.#key) { this.#key = key; chart.glow = lit.length ? { on: lit, loss: cost.price((a + b) / 2) > close } : null; chart.hush('price', chart.glow !== null); }
    } else if (chart.glow) chart.glow = null;
    (this.#hover ??= new HoverCard()).show(lines, box.left + chart.plotW - 14, box.top + at.y); chart.invalidateOver();
  }
}
