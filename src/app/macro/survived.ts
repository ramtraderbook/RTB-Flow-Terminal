import { t, tn } from '../i18n.ts';
import { el, setHidden } from '../dom.ts';
import { DAY, type Days } from './candles.ts';
import type { LeftTable } from './data.ts';
import { loadLeft } from './load.ts';
import { coinsText, dayWords, macroPrice, shareText } from './dates.ts';
import type { MacroPage } from './page.ts';

/**
 * What survived: a band of prices pulled out on the column at the right lights up every time the price stood there, and for each of those visits
 * says how many coins moved then and how many of them have not moved since. A support is said to be where people bought: this is what is left
 * of them. A coin that moved is not a coin that was sold (exchanges move their own), so it is called moved, never bought.
 */
export interface Visit { /** The first and last day, and the days within the band between them. */ readonly from: number; readonly to: number; readonly days: number; /** Coins that last moved there when the visit was over, and those still there at the date asked about. */ readonly moved: number; readonly left: number; /** The largest day's part of what is left. */ readonly largest: number }

/** The days that closed within a band, as visits: days no more than ten apart are one. */
export function visitsOf(days: Days, lo: number, hi: number, until = days.n, gap = 10): { from: number; to: number; at: number[] }[] {
  const out: { from: number; to: number; at: number[] }[] = [];
  for (let i = 0; i < until; i++) { const c = days.c[i]!; if (c < lo || c > hi) continue; const last = out[out.length - 1]; if (last && i - last.to <= gap) { last.to = i; last.at.push(i); } else out.push({ from: i, to: i, at: [i] }); }
  return out;
}
/** Each visit's coins: those there at the first date that knows its last day, and those there at the newest date by `t`. */
export function survivorsOf(days: Days, left: LeftTable, lo: number, hi: number, until = days.n): Visit[] {
  const shift = Math.round((days.from - left.from) / DAY), end = left.dateAt(days.from + until * DAY); if (end < 0) return [];
  return visitsOf(days, lo, hi, until).map(v => {
    const known = v.at.map(d => d + shift).filter(d => d >= 0 && d < left.days), after = known.length ? Math.min(end, left.since(known[known.length - 1]!)) : end; let moved = 0, there = 0, largest = 0;
    for (const d of known) { moved += left.left(d, after); const n = left.left(d, end); there += n; if (n > largest) largest = n; }
    return { from: v.from, to: v.to, days: v.at.length, moved: Math.max(moved, there), left: there, largest };
  });
}

export class Survived {
  readonly root = el('div', { class: 'mc-survived', hidden: true });
  #left: LeftTable | null = null; #band: { lo: number; hi: number } | null = null; #key = '';
  constructor(private page: MacroPage) {}

  /** A band pulled out (still under the hand, or let go). */
  band(lo: number, hi: number, done: boolean): void {
    if (this.page.coin !== 'BTC' || !(hi > lo * 1.002)) return;
    this.#band = { lo, hi }; this.#key = '';
    if (!this.#left) void loadLeft('left').then(l => { this.#left = l; this.#key = ''; this.refresh(); });
    this.#light(); if (done) this.refresh(); this.page.chart.invalidate();
  }
  clear(): void { this.#band = null; this.#key = ''; this.page.chart.band = null; setHidden(this.root, true); }
  /** A press on the chart outside the band lets go of it. */
  press(_x: number, y: number): void { const b = this.#band; if (!b) return; const p = this.page.chart.view.pOf(y, this.page.chart.plotH); if (p < b.lo || p > b.hi) { this.clear(); this.page.chart.invalidate(); } }
  #light(): void { const b = this.#band; this.page.chart.band = b ? { ...b, visits: visitsOf(this.page.days, b.lo, b.hi).map(v => ({ from: v.from, to: v.to })) } : null; }

  refresh(): void {
    const b = this.#band, days = this.page.days; if (!b || this.page.coin !== 'BTC' || !days.n) { if (!b) return; this.clear(); return; }
    this.#light(); const key = `${b.lo}|${b.hi}|${days.n}|${!!this.#left}`; if (key === this.#key) return; this.#key = key; setHidden(this.root, false);
    const off = el('button', { type: 'button', class: 'panel-x', tip: t('Close'), ariaLabel: t('Close') }); off.onclick = () => { this.clear(); this.page.chart.invalidate(); };
    const head = el('div', { class: 'mc-sv-head' }, el('b', { textContent: t('Coins still unmoved at {lo} to {hi}', { lo: macroPrice(b.lo), hi: macroPrice(b.hi) }) }), off);
    if (!this.#left) { this.root.replaceChildren(head, el('p', { textContent: t('Counting the coins…') })); return; }
    const visits = survivorsOf(days, this.#left, b.lo, b.hi); if (!visits.length) { this.root.replaceChildren(head, el('p', { textContent: t('No day closed in this price band.') })); return; }
    const now = visits[visits.length - 1]!, live = now.to >= days.n - 11, past = live ? visits.slice(0, -1) : visits, moved = past.reduce((s, v) => s + v.moved, 0), left = past.reduce((s, v) => s + v.left, 0), all = visits.reduce((s, v) => s + v.left, 0), most = Math.max(...visits.map(v => v.moved), 1);
    const said = past.length && moved ? t('Of the {moved} coins that moved here on earlier visits, {left} ({share}) have not moved since.', { moved: coinsText(moved), left: coinsText(left), share: shareText(left / moved) }) : t('The price is here for the first time.');
    const rows = [...visits].sort((x, y) => y.moved - x.moved).slice(0, 8).sort((x, y) => x.from - y.from).map(v => {
      const bar = el('span', { class: 'mc-sv-bar' }, el('i', {}), el('b', {})), wide = Math.sqrt(v.moved / most) * 100; bar.style.setProperty('--all', `${wide.toFixed(1)}%`); bar.style.setProperty('--left', `${(v.moved ? v.left / v.moved * 100 : 0).toFixed(1)}%`);
      const one = v.left > 5000 && v.largest > v.left * 0.6;
      const row = el('button', { type: 'button', class: `mc-sv-row${v === now && live ? ' now' : ''}`, tip: `${tn(v.days, '{n} day closed here', '{n} days closed here')}. ${t('{moved} coins moved, and {left} have not moved since.', { moved: Math.round(v.moved).toLocaleString('en-US'), left: Math.round(v.left).toLocaleString('en-US') })}${one ? ` ${t('Most of what is left moved on a single day: probably one owner rearranging coins.')}` : ''}` },
        el('span', { class: 'mc-sv-when', textContent: this.#when(v) }), bar, el('span', { class: 'mc-sv-share', textContent: `${v.moved ? shareText(v.left / v.moved) : '–'}${one ? ' *' : ''}` }));
      row.onclick = () => { const f = days.from + v.from * DAY, to = days.from + v.to * DAY, room = Math.max(120 * DAY, (to - f) * 1.5); this.page.chart.go(f - room, to + room); }; return row;
    });
    const total = el('p', { class: 'mc-sv-total', textContent: t('{n} coins last moved in this price band, {share} of them on this visit.', { n: coinsText(all), share: shareText(live && all ? now.left / all : 0) }) });
    this.root.replaceChildren(head, el('p', { textContent: said }), el('div', { class: 'mc-sv-rows' }, ...rows), ...(live ? [total] : []), el('p', { class: 'mc-sv-key' }, el('i', { class: 'left' }), t('still unmoved'), el('i', { class: 'gone' }), t('moved on')));
  }
  #when(v: Visit): string { const d = this.page.days.from, a = d + v.from * DAY, b = d + v.to * DAY; return v.to - v.from < 45 ? dayWords(a) : `${dayWords(a)} – ${dayWords(b)}`; }
  place(): void { const c = this.page.chart, most = `${Math.min(c.width - 24, c.plotW - 20)}px`; if (this.root.style.maxWidth !== most) this.root.style.maxWidth = most; const foot = `${c.height - c.plotH + (this.page.asOf !== null ? 48 : 22)}px`, right = `${c.width - c.plotW + 10}px`; if (this.root.style.bottom !== foot) this.root.style.bottom = foot; if (this.root.style.right !== right) this.root.style.right = right; }
}
