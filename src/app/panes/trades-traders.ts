import { el } from '../dom.ts';
import { t } from '../i18n.ts';
import { clock, clockSeconds, price as fmtPrice, usd as fmtUsd } from '../format.ts';
import { currentCoin, scaledUsd } from '../coin.ts';
import { coinText, inCoins, amount, signedAmount, units } from '../units.ts';
import { PALETTES, type Palette } from '../theme.ts';
import { pixelRatio } from '../pixel-ratio.ts';
import { pageNow, replaying } from '../replay/clock.ts';
import { isPhone } from '../device.ts';
import { paintInfoBox, type InfoLine } from '../infobox.ts';
import { fitText } from '../text-fit.ts';
import { PNL_BANDS, SIZE_BANDS, traderName } from '../hl-sides.ts';
import { FlowSlotCache, flowEdge, rowIndexAt, sumRows } from '../live-lanes.ts';
import type { TraderTape } from '../trader-tape.ts';
import type { TraderFeed } from './cvd-pane.ts';
import type { Store } from '../store.ts';
import { fullScale, barLength } from '../trades/blocks.ts';
import { DIVIDER_ROW, InkCache, ORDER_TINT, TIERS, amountText } from '../trades/style.ts';
import { MINUS, OTHER, PAIR_SCALE, PLUS, PairRows, blocksOfMinutes, blocksOfOrders, byMinutes, pairBarFull, pairSums, pairsOfRow, pairTier, rowPrice, type Pair, type PairBlock, type PairRow } from '../trades/pairs.ts';
import { TINT_TOP_DARK, TINT_TOP_LIGHT } from './trades-orders.ts';
import { setText } from './lower-panes.ts';
import { Strip, type StripRows } from './strip.ts';

const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', SANS = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
const PAD = 6, MIN = 60_000, BLOCK_ROW = 44, GAP_ROW = DIVIDER_ROW;
/** What the last minute did is worked out again at most this often, and blocks added up from orders. */
const SUMS_MS = 250;
/** The blocks read to begin with, and at most, however far the list is scrolled: seven days of minutes (the reader keeps eight day files). */
const BLOCKS_FIRST = 150, REACH_MS = 7 * 24 * 60 * MIN;
/** The last minute's orders, or the last hour's minutes: what a column's head adds up. */
const HEAD_MINUTES = 60;

/** What the view needs from the page: the counted minutes and the Plus pass (the By trader view's feed), and the orders. */
export interface PairFeed extends TraderFeed { tape: TraderTape }

/**
 * The Tape in two columns, +PnL beside −PnL (`trades/pairs.ts` adds the rows up; Karl, 2026-12-22). As Each order the two columns move apart, each with its
 * own group's orders and at their pace (`trader-tape.ts` plays them out by their own times): one running while the other stands is the point of it. As blocks
 * of time both groups stand in one row. Hyperliquid BTC alone, a part of Plus. `panes/trades-view.ts` is the shell around it.
 */
export class TraderColumns {
  readonly root = el('div', { class: 'trades-pair', hidden: true });
  #heads = [PLUS, MINUS].map(() => {
    const name = el('strong', { class: 'tp-name' }), pace = el('span', { class: 'tp-pace' }), up = el('span', { class: 'tp-up' }), down = el('span', { class: 'tp-down' }), bar = el('i', { class: 'tp-lean' });
    return { root: el('div', { class: 'tp-head' }, el('div', { class: 'tp-line' }, name, pace), el('div', { class: 'tp-line' }, up, down), bar), name, pace, up, down, bar };
  });
  #headRow = el('div', { class: 'tp-heads' }, ...this.#heads.map(h => h.root));
  #body = el('div', { class: 'tp-body' });
  #foot = el('div', { class: 'tp-foot' });
  #say = el('p', { class: 'tp-say' });
  #plus = el('button', { type: 'button', class: 'pos-plus-link', textContent: t('See what Plus adds'), onclick: () => { this.#feed?.seePlus(this.#plus); } });
  #minute = el('button', { type: 'button', class: 'pos-plus-link', textContent: t('Show blocks of 1 minute'), onclick: () => this.onUnit(60) });
  #note = el('div', { class: 'tp-note', hidden: true }, this.#say, this.#plus, this.#minute);
  #over = el('canvas', { class: 'tp-over' });
  readonly columns: [Strip, Strip] = [new Strip(t('+PnL')), new Strip(t('−PnL'))];
  readonly blocks = new Strip(t('Tape'));
  #feed: PairFeed | null = null;
  #palette: Palette = PALETTES.light!;
  #inks = new InkCache();
  #shown = false; #frame = 0; #tick = 0;
  #rows = new PairRows(); #put = 0; #rowsKey = '';
  #blocks: PairBlock[] = []; #blocksKey = ''; #blocksAt = -Infinity; #back = BLOCKS_FIRST;
  #slots = new FlowSlotCache(); #reading = false;
  #sums: [Pair, Pair, Pair] | null = null; #sumsAt = -Infinity;
  #point: { strip: Strip; i: number; x: number; y: number } | null = null; #overDrawn = false;
  /** What the shell's status line says. */
  status = '';
  onStatus: () => void = () => {};
  onUnit: (unit: number) => void = () => {};
  onGoTo: (t0: number, t1: number, p0: number, p1: number) => void = () => {};

  constructor(private store: Store) {
    this.#body.append(this.columns[0].root, this.columns[1].root, this.blocks.root, this.#over, this.#note);
    this.root.append(this.#headRow, this.#body, this.#foot);
    for (const strip of [...this.columns, this.blocks]) {
      strip.onPoint = (i, x, y) => {
        if (i === null && this.#point && this.#point.strip !== strip) return;
        this.#point = i === null ? null : { strip, i, x, y };
        this.#hover(); this.#paintOver();
      };
      strip.onPick = i => this.#pick(strip, i);
    }
    this.blocks.onEnd = () => { if (this.#back * this.#unitMs < REACH_MS && byMinutes(this.#unit)) { this.#back *= 2; this.#blocksKey = ''; this.invalidate(); } };
    document.addEventListener('visibilitychange', this.#onVisible);
  }
  dispose(): void { this.setShown(false); document.removeEventListener('visibilitychange', this.#onVisible); for (const s of [...this.columns, this.blocks]) s.dispose(); }
  #onVisible = (): void => { this.#sync(); this.invalidate(); };

  get offered(): boolean { return this.#feed !== null && !isPhone(); }
  setFeed(feed: PairFeed): void {
    this.#feed = feed;
    feed.flows.subscribe(() => { if (this.#shown && byMinutes(this.#unit)) this.invalidate(); });
    feed.tape.onChange = () => { if (this.#shown) this.invalidate(); };
  }
  get #unit(): number { return this.store.state.trades.unit; }
  get #unitMs(): number { return this.#unit * 1000; }

  setShown(shown: boolean): void {
    if (shown === this.#shown) return;
    this.#shown = shown; this.root.hidden = !shown;
    window.clearInterval(this.#tick); this.#tick = 0;
    if (shown) this.#tick = window.setInterval(() => { if (!document.hidden) this.invalidate(); }, 1000);
    else { this.#point = null; this.#hover(); if (this.#frame) { cancelAnimationFrame(this.#frame); this.#frame = 0; } }
    this.#sync(); this.refresh();
  }
  setPalette(p: Palette): void { this.#palette = p; for (const s of [...this.columns, this.blocks]) s.panel = p.panel; this.redraw(); }
  /** The settings changed: the rows are made again, from the newest. */
  refresh(): void { this.#rowsKey = ''; this.#blocksKey = ''; this.#back = BLOCKS_FIRST; this.#sums = null; this.#sync(); this.redraw(); }
  /** What the rows are drawn with changed (theme, units, clock, language). */
  redraw(): void { this.#rowsKey = ''; this.#blocksKey = ''; this.#sums = null; this.invalidate(); }
  invalidate(): void { if (!this.#frame && this.#shown) this.#frame = requestAnimationFrame(() => { this.#frame = 0; this.#render(); }); }

  /** Which lists show and what is read: nothing is asked for out of sight, nor the orders where the minutes make the blocks. */
  #sync(): void {
    const on = this.#shown && !document.hidden, ready = on && this.#reason() === null, orders = this.#unit === 0;
    this.#feed?.tape.setActive(ready && !byMinutes(this.#unit) && !replaying());
    if (!(ready && byMinutes(this.#unit))) this.#pause();
    this.columns[0].setShown(this.#shown && orders); this.columns[1].setShown(this.#shown && orders); this.blocks.setShown(this.#shown && !orders);
  }
  #pause(): void {
    if (!this.#reading) return;
    this.#reading = false;
    this.#feed?.flows.ensure({ t0: 0, t1: 0, tfMs: MIN, now: Date.now(), visible: false, replayAt: null, active: false, coin: currentCoin().coin });
  }

  /** Why nothing can be shown whatever is read, or null. */
  #reason(): 'coin' | 'plus' | null { return currentCoin().coin !== 'BTC' ? 'coin' : !this.#feed?.allowed() ? 'plus' : null; }
  /** What stands in place of the rows, or null where there are some. */
  #words(): string | null {
    const feed = this.#feed, why = this.#reason();
    if (!feed || why === 'coin') return t('Trader groups are recorded for BTC only.');
    if (why === 'plus') return t('The trader groups are part of Plus.');
    const { flows, tape } = feed, refused = t('The server did not accept this browser\'s Plus. Plus is checked again shortly.');
    if (byMinutes(this.#unit)) {
      if (flows.refused) return refused;
      if (flows.featureOff) return t('This server does not record trader groups.');
      if (this.#blocks.length) return null;
      if (flows.trouble) return t('The trader groups could not be read. They are asked for again shortly.');
      return flows.loading || !flows.hasAnswered ? t('Loading…') : t('No trader groups recorded for this window.');
    }
    if (replaying()) return t('Single orders by trader group are live only. In a replay, choose blocks of a minute or longer.');
    if (tape.state === 'refused') return refused;
    if (tape.state === 'missing') return t('The server does not send single orders by trader group yet. Blocks of a minute or longer are there.');
    if (this.#unit === 0 ? this.#rows.rows[0].length + this.#rows.rows[1].length : this.#blocks.length) return null;
    if (tape.state === 'failed') return t('The trader groups could not be read. They are asked for again shortly.');
    return tape.state === 'on' ? t('Waiting for live orders') : t('Loading…');
  }

  #render(): void {
    if (!this.#shown || document.hidden) return;
    // A pass that came or went, or a replay begun or ended, changes what is read.
    this.#sync();
    const feed = this.#feed, s = this.store.state.trades, wall = Date.now(), coins = inCoins();
    const look = `${units()}|${document.documentElement.lang}|${this.store.state.timeZone}|${this.#palette.panel}|${this.#palette.text}|${s.minUsd}|${this.#unit}`;
    const filter = { minUsd: s.minUsd === 0 ? 0 : scaledUsd(s.minUsd), side: s.side, group: s.group };
    if (feed && this.#reason() === null) {
      if (byMinutes(this.#unit)) this.#readMinutes(feed, coins, look);
      else if (!replaying()) {
        const { tape } = feed, came = tape.release(wall), key = `${look}|${s.side}|${s.group}|${tape.epoch}`;
        if (this.#unit === 0) {
          if (key !== this.#rowsKey) { this.#rowsKey = key; this.#rows.clear(); this.#put = 0; }
          if (this.#put < tape.out) {
            this.#rows.add(tape.orders, this.#put, tape.out, tape.gaps, filter); this.#put = tape.out;
            for (const c of this.columns) c.invalidate();
          }
        } else if (key !== this.#blocksKey || (wall - this.#blocksAt >= SUMS_MS && came + this.#owed > 0)) {
          this.#blocksKey = key; this.#blocksAt = wall; this.#owed = 0;
          this.#blocks = blocksOfOrders(tape.orders, tape.out, this.#unitMs, filter, tape.since, tape.clock.head, tape.gaps, coins); this.blocks.invalidate();
        } else this.#owed += came;
        if (!this.#sums || wall - this.#sumsAt >= SUMS_MS) { this.#sumsAt = wall; this.#sums = pairSums(tape.orders, tape.out, tape.clock.head - MIN, tape.clock.head, coins); }
        // Orders waiting for the playhead: it is looked at again on the next frame.
        if (tape.out < tape.orders.length) this.invalidate();
      }
    }
    for (const [c, strip] of this.columns.entries()) { strip.look = look; strip.rows = this.#orderRows(this.#rows.rows[c]!); }
    this.blocks.look = look; this.blocks.rows = this.#blockRows();
    this.#heading(); this.#sayWhy();
  }
  #owed = 0;

  #readMinutes(feed: PairFeed, coins: boolean, look: string): void {
    const { flows } = feed, now = pageNow(), replayAt = replaying() ? now : null, unitMs = this.#unitMs, to = Math.ceil((now + 1) / unitMs) * unitMs;
    const from = to - Math.max(HEAD_MINUTES * MIN, Math.min(REACH_MS, this.#back * unitMs));
    this.#reading = true;
    flows.ensure({ t0: from, t1: to, tfMs: unitMs, now: Date.now(), visible: true, replayAt, active: true, coin: currentCoin().coin });
    const edge = flowEdge(flows.newestEnd, flows.tailAt, now, replayAt), key = `${look}|${this.store.state.trades.side}|${flows.version}|${from}|${edge}|${flows.since}`;
    if (key === this.#blocksKey) return;
    this.#blocksKey = key;
    const slots = this.#slots.get({ historyVersion: flows.historyVersion, tailVersion: flows.tailVersion, tailChangedFrom: flows.tailChangedFrom, step: unitMs, replayAt, from, to }, () => flows.dataView());
    this.#blocks = blocksOfMinutes({ slots, unitMs, from, to, since: flows.since, edge, knows: at => flows.knows(at, at + unitMs, unitMs), side: this.store.state.trades.side, coins });
    // The head says the last hour: of the minutes themselves, whatever the blocks are.
    const rows = this.#slots.rows, a = edge - HEAD_MINUTES * MIN, hour = rows.slice(rowIndexAt(rows, a));
    this.#sums = pairsOfRow(sumRows(a, hour, coins), sumRows(a, hour, false), 'both');
    this.blocks.invalidate();
  }

  // ---- the head, the foot, the words ------------------------------------------------------------------------------------------------

  #heading(): void {
    const minutes = byMinutes(this.#unit), sums = this.#sums, words = this.#words() !== null, size = (v: number): string => inCoins() ? coinText(v) : amountText(v);
    for (const [c, h] of this.#heads.entries()) {
      const g = words ? undefined : sums?.[c];
      setText(h.name, c === PLUS ? t('+PnL') : t('−PnL'));
      setText(h.pace, !g ? '' : minutes ? t('last hour') : t('{n} a minute', { n: String(g.orders) }));
      setText(h.up, g ? `▲ ${size(g.buy)}` : ''); setText(h.down, g ? `▼ ${size(g.sell)}` : '');
      const all = g ? g.buyUsd + g.sellUsd : 0;
      h.bar.hidden = !(all > 0); h.bar.style.setProperty('--up', `${all > 0 ? (g!.buyUsd / all * 100).toFixed(1) : 50}%`);
      const tip = `${c === PLUS ? t('Traders whose all-time profit on Hyperliquid is above zero.') : t('Traders whose all-time profit on Hyperliquid is below zero.')} ${minutes ? t('Bought and sold at market in the last hour.') : t('Bought and sold at market in the last minute.')}`;
      if (h.root.dataset.tip !== tip) h.root.dataset.tip = tip;
    }
    const other = words ? undefined : sums?.[OTHER], bits: string[] = [];
    if (other && other.buyUsd + other.sellUsd > 0) bits.push(t('Unlabelled: ▲ {b} ▼ {s}', { b: size(other.buy), s: size(other.sell) }));
    if (!words && minutes && this.store.state.trades.minUsd > 0) bits.push(t('Every order size counted'));
    setText(this.#foot, bits.join(' · '));
    this.#foot.hidden = !bits.length;
    const tip = t('Market orders whose trader is in no group: the wallet is not among those HyperTracker follows, or not yet. Blocks of whole minutes count orders of every size.');
    if (this.#foot.dataset.tip !== tip) this.#foot.dataset.tip = tip;
    const tape = this.#feed?.tape;
    const status = words ? '' : this.#unit === 0 ? tape && Number.isFinite(tape.since) ? t('Since {time}', { time: clockSeconds(tape.since) }) : '' : t('√ size, full ${usd}', { usd: fmtUsd(this.#full()) });
    if (status !== this.status) { this.status = status; this.onStatus(); }
  }
  #sayWhy(): void {
    const words = this.#words(), why = this.#reason();
    this.#note.hidden = words === null; setText(this.#say, words ?? '');
    this.#plus.hidden = why !== 'plus'; this.#minute.hidden = why !== null || byMinutes(this.#unit) || !(replaying() || this.#feed?.tape.state === 'missing');
  }

  // ---- the rows ---------------------------------------------------------------------------------------------------------------------

  #full(): number { return scaledUsd(fullScale(Math.max(1, this.#unit)) * PAIR_SCALE); }
  #whale(): number { return scaledUsd(this.store.state.sounds.tiers.find(x => x.id === 'whale')?.usd ?? 400_000); }
  #orderRows(rows: readonly PairRow[]): StripRows {
    const whale = this.#whale(), tier = (r: PairRow): (typeof TIERS)[number] => TIERS[pairTier(r.usd, scaledUsd, whale)]!, full = scaledUsd(pairBarFull(this.store.state.trades.minUsd)), grouped = this.store.state.trades.group;
    return {
      length: rows.length, id: i => rows[i]!.id, height: i => { const r = rows[i]!; return r.gap !== null ? GAP_ROW : tier(r).row; }, sig: i => { const r = rows[i]!; return `${r.count}|${r.usd}`; },
      paint: (ctx, i, w, h) => {
        const r = rows[i]!, p = this.#palette;
        if (r.gap !== null) { this.#gapRow(ctx, w, h, t('Orders may be missing')); return; }
        const tr = tier(r), ink = this.#inks.get(p, r.buy, ORDER_TINT, p.dark ? TINT_TOP_DARK : TINT_TOP_LIGHT), mid = h / 2;
        ctx.fillStyle = ink.bg; ctx.fillRect(0, 0, w, h);
        ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
        let x = PAD;
        if (w >= 170) { ctx.font = `11px ${MONO}`; ctx.fillStyle = ink.muted; const at = clockSeconds(r.t), said = w >= 215 ? at : at.slice(3); ctx.fillText(said, x, mid); x += ctx.measureText(said).width + 6; }
        ctx.font = `10px ${MONO}`; ctx.fillStyle = ink.glyph; ctx.fillText(r.buy ? '▲' : '▼', x, mid); x += 14;
        // The amount, and before it how many orders; the bar takes what is left between.
        ctx.font = `${tr.weight} ${w < 130 ? Math.min(14, tr.amountPx) : tr.amountPx}px ${MONO}`; ctx.fillStyle = ink.text; ctx.textAlign = 'right';
        const size = inCoins() ? coinText(r.coins) : amountText(r.usd), aw = ctx.measureText(size).width;
        ctx.fillText(size, w - PAD, mid);
        // One room for every row, the widest amount and count kept clear, so a bar's length means the same dollars in each.
        const counts = grouped && w >= 130;
        if (r.count > 1 && counts) { ctx.font = `10px ${MONO}`; ctx.fillStyle = ink.muted; ctx.fillText(`×${r.count}`, w - PAD - aw - 5, mid); }
        const room = w - PAD - (w < 130 ? 54 : 64) - (counts ? 24 : 0) - 4 - x;
        if (room >= 14) { ctx.fillStyle = ink.bar; const bh = tr.row >= 30 ? 12 : 10; ctx.fillRect(x, mid - bh / 2, Math.round(barLength(r.usd, full, room)), bh); }
      },
    };
  }
  #blockRows(): StripRows {
    const rows = this.#blocks, full = this.#full();
    const figure = (g: Pair): string => `${g.buyUsd}|${g.sellUsd}`;
    return {
      length: rows.length, id: i => rows[i]!.t, height: i => rows[i]!.gapTo !== null ? GAP_ROW : BLOCK_ROW,
      sig: i => { const b = rows[i]!; return `${figure(b.groups[0])}|${figure(b.groups[1])}|${b.forming}|${b.partial}|${b.gapTo}`; },
      paint: (ctx, i, w, h) => {
        const b = rows[i]!, p = this.#palette, at = this.#unit % 60 === 0 ? clock(b.t) : clockSeconds(b.t);
        if (b.gapTo !== null) { this.#gapRow(ctx, w, h, t('Not recorded {from}–{to}', { from: clock(b.t), to: clock(b.gapTo) })); return; }
        ctx.fillStyle = p.panel; ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = p.line; ctx.fillRect(0, h - 1, w, 1);
        // Narrow: the time over the line between the groups' halves; else a column of its own at the left.
        const narrow = w < 300, left = narrow ? 0 : this.#unit % 60 === 0 ? 48 : 64, half = (w - left) / 2, top = narrow ? 13 : 0, lineH = (h - 1 - top) / 2;
        ctx.textBaseline = 'middle'; ctx.font = `${narrow ? 10 : 11}px ${MONO}`; ctx.fillStyle = b.forming ? p.text : p.muted; ctx.textAlign = narrow ? 'center' : 'left';
        ctx.fillText(`${at}${b.partial ? ' ≈' : ''}`, narrow ? w / 2 : PAD, narrow ? 7 : (h - 1) / 2);
        ctx.fillStyle = p.line; ctx.fillRect(Math.round(left + half), top, 1, h - top);
        for (const c of [PLUS, MINUS]) {
          const g = b.groups[c], x0 = left + c * half + PAD, x1 = left + (c + 1) * half - PAD;
          for (const [k, buy] of [true, false].entries()) {
            const usd = buy ? g.buyUsd : g.sellUsd, v = buy ? g.buy : g.sell, y = top + lineH * (k + 0.5), ink = this.#inks.get(p, buy, 0, p.dark ? TINT_TOP_DARK : TINT_TOP_LIGHT);
            const lead = usd > (buy ? g.sellUsd : g.buyUsd);
            ctx.font = `9px ${MONO}`; ctx.textAlign = 'left'; ctx.fillStyle = ink.glyph; ctx.fillText(buy ? '▲' : '▼', x0, y);
            ctx.font = `${lead ? 650 : 400} 12px ${MONO}`; ctx.textAlign = 'right'; ctx.fillStyle = usd > 0 ? p.text : p.muted;
            const size = !(usd > 0) ? '–' : inCoins() ? coinText(v) : amountText(usd);
            ctx.fillText(size, x1, y);
            const room = x1 - Math.max(ctx.measureText(size).width, 46) - 5 - (x0 + 12);
            if (room >= 10 && usd > 0) { ctx.fillStyle = ink.bar; ctx.fillRect(x0 + 12, y - 4, Math.round(barLength(usd, full, room)), 8); }
          }
        }
      },
    };
  }
  #gapRow(ctx: CanvasRenderingContext2D, w: number, h: number, words: string): void {
    const p = this.#palette;
    ctx.fillStyle = p.panel; ctx.fillRect(0, 0, w, h);
    ctx.font = `10.5px ${SANS}`; ctx.fillStyle = p.muted; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(fitText(s => ctx.measureText(s).width, words, w - 8), w / 2, h / 2);
    ctx.fillStyle = p.line; ctx.fillRect(0, 0, w, 1); ctx.fillRect(0, h - 1, w, 1);
  }

  // ---- pointing ---------------------------------------------------------------------------------------------------------------------

  #at(): { row: PairRow } | { block: PairBlock } | null {
    const at = this.#point;
    if (!at) return null;
    if (at.strip === this.blocks) { const block = this.#blocks[at.i]; return block ? { block } : null; }
    const row = this.#rows.rows[at.strip === this.columns[0] ? 0 : 1][at.i];
    return row ? { row } : null;
  }
  /** The row pointed at sets the page's shared time (none in a replay's live list). */
  #hover(): void {
    const at = this.#at(), hover = this.store.state.hover;
    const when = !at ? null : 'row' in at ? at.row.gap === null ? { t: at.row.t, price: rowPrice(at.row) } : null : at.block.gapTo === null ? { t: at.block.t + this.#unitMs / 2, price: null } : null;
    if (!when) { if (hover?.source === 'trades') this.store.set({ hover: null }); return; }
    if (hover?.source === 'trades' && hover.t === when.t) return;
    this.store.set({ hover: { ...when, y: 0, source: 'trades' } });
  }
  #pick(strip: Strip, i: number): void {
    if (replaying() && this.#unit === 0) return;
    this.#point = { strip, i, x: this.#point?.x ?? 0, y: this.#point?.y ?? 0 };
    const at = this.#at();
    if (!at) return;
    if ('row' in at) { if (at.row.gap === null) this.onGoTo(at.row.t, at.row.t, rowPrice(at.row), rowPrice(at.row)); } else if (at.block.gapTo === null) this.onGoTo(at.block.t, at.block.t + this.#unitMs, NaN, NaN);
  }
  /** What the box beside the pointer says. */
  lines(): InfoLine[] {
    const at = this.#at();
    if (!at) return [];
    const go: InfoLine = { text: t('Click to show it on the map'), color: 'muted' };
    if ('row' in at) {
      const r = at.row;
      if (r.gap !== null) return [{ text: t('Orders may be missing'), bold: true }, { text: t('The orders after {time} did not all reach this page.', { time: clockSeconds(r.gap) }), color: 'muted', wrap: true }];
      const pnl = PNL_BANDS[r.pnl], size = SIZE_BANDS[r.size], ms = String(((r.t % 1000) + 1000) % 1000).padStart(3, '0');
      return [
        { text: `${r.buy ? t('BUY') : t('SELL')}  ${inCoins() ? amount(r.coins) : amountText(r.usd)}`, bold: true, color: r.buy ? 'buy' : 'sell' },
        ...(pnl ? [{ text: traderName(`pnl${pnl.id}`) }] : []), ...(size ? [{ text: traderName(`size${size.id}`) }] : []),
        { label: t('Price'), text: fmtPrice(rowPrice(r)) }, ...(r.count > 1 ? [{ label: t('Orders'), text: String(r.count) }] : []), { label: t('Time'), text: `${clockSeconds(r.t)}.${ms}` }, go];
    }
    const b = at.block, fine = this.#unit % 60 !== 0, say = fine ? clockSeconds : clock, about = b.partial ? '≈' : '';
    if (b.gapTo !== null) return [{ text: t('Not recorded {from}–{to}', { from: clock(b.t), to: clock(b.gapTo) }), bold: true }];
    const out: InfoLine[] = [{ text: `${say(b.t)}–${say(b.t + this.#unitMs)}`, bold: true }];
    for (const [c, name] of [[PLUS, t('+PnL')], [MINUS, t('−PnL')], [OTHER, t('Unlabelled')]] as const) {
      const g = b.groups[c], net = g.buy - g.sell;
      if (c === OTHER && !(g.buyUsd + g.sellUsd > 0)) continue;
      out.push({ text: name, bold: true, rule: true }, { label: t('Bought'), text: about + amount(g.buy) }, { label: t('Sold'), text: about + amount(g.sell) },
        { label: t('Net'), text: about + signedAmount(net), color: net > 0 ? 'below' : net < 0 ? 'above' : 'text' });
    }
    if (b.partial) out.push({ text: t('Some of this block was not recorded: its figures (≈) leave it out.'), color: 'muted', wrap: true, rule: true });
    return [...out, go];
  }
  #paintOver(): void {
    const lines = this.#point ? this.lines() : [];
    if (!lines.length && !this.#overDrawn) return;
    const box = this.#body.getBoundingClientRect(), dpr = pixelRatio(), w = Math.floor(box.width), h = Math.floor(box.height), c = this.#over, ctx = c.getContext('2d')!;
    const W = Math.max(1, Math.round(w * dpr)), H = Math.max(1, Math.round(h * dpr));
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; c.style.width = `${w}px`; c.style.height = `${h}px`; }
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W, H); this.#overDrawn = lines.length > 0;
    const at = this.#point;
    if (!lines.length || !at) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const x = at.x + at.strip.root.getBoundingClientRect().left - box.left;
    paintInfoBox(ctx, lines, x, at.y, { x0: 0, y0: 0, x1: w, y1: h }, this.#palette, { placement: at.y < h / 2 ? 'down' : 'up' });
  }
  /** The rows of the two columns and the reader behind them, for the checks. */
  get lists(): readonly (readonly PairRow[])[] { return this.#rows.rows; }
  get tape(): TraderTape | null { return this.#feed?.tape ?? null; }
  /** What the view shows, for the checks. */
  get snapshot(): { state: string; words: string | null; put: number; columns: Strip['snapshot'][]; blocks: PairBlock[]; sums: [Pair, Pair, Pair] | null; lag: number } {
    return { state: this.#feed?.tape.state ?? '', words: this.#words(), put: this.#put, columns: this.columns.map(c => c.snapshot), blocks: this.#blocks, sums: this.#sums, lag: this.#feed?.tape.clock.lag ?? NaN };
  }
}
