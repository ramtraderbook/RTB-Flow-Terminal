import test from 'node:test';
import assert from 'node:assert/strict';
import type { Bar, Row, VenuePart } from '../src/app/footprint/types.ts';
import { SignalsCache } from '../src/app/footprint/signals/cache.ts';
import { exhaustionOf } from '../src/app/footprint/signals/exhaustion.ts';
import { unusualOf } from '../src/app/footprint/signals/unusual.ts';
import { bigOrdersOf, type BigOrderLike } from '../src/app/footprint/signals/big-orders.ts';
import { pocPathOf } from '../src/app/footprint/signals/poc-path.ts';
import { candleExact } from '../src/app/footprint/signals/common.ts';
import { binOf } from '../src/shared/footprint.ts';

const M1 = 60_000, M5 = 5 * M1, SETTLE = 2 * M1;
const T0 = Date.UTC(2026, 11, 20, 0), SLOTS = 26, TF = M5;

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; };
}
const rnd = rng(90210);
const pick = <T,>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)]!;
const round2 = (x: number): number => Math.round(x * 100) / 100;
const slotTime = (i: number): number => T0 + i * TF;

function randomRows(): Row[] {
  const out: Row[] = [];
  const base = 100 + Math.floor(rnd() * 3) * 5;
  const span = 3 + Math.floor(rnd() * 8);
  for (let j = 0; j < span; j++) {
    if (rnd() < 0.15) continue;
    const vol = rnd() < 0.1 ? 0 : round2(5 + rnd() * 500);
    const buy = round2(vol * rnd());
    out.push([base + j, buy, round2(vol - buy)]);
  }
  if (rnd() < 0.3) out.reverse();
  return out;
}
function randomParts(rows: Row[]): VenuePart[][] | undefined {
  if (rnd() < 0.4) return undefined;
  return rows.map(([, buy, sell]): VenuePart[] => {
    const take = rnd() < 0.5 ? 0.5 : 0.25;
    const b1 = round2(buy * take), s1 = round2(sell * take);
    return [['a', b1, s1], ['b', round2(buy - b1), round2(sell - s1)]];
  });
}
function randomBar(t: number): Bar {
  const rows = randomRows(), parts = randomParts(rows);
  const minutes = rnd() < 0.15 ? (rnd() < 0.5 ? 0 : 3) : 5;
  return { t, rows, buyUsd: 0, sellUsd: 0, minutes, ...(parts ? { parts } : {}) };
}
function makePrint(t: number): BigOrderLike {
  return {
    t, side: rnd() < 0.5 ? 'buy' : 'sell', price: round2(100 + rnd() * 12),
    usd: round2(20_000 + rnd() * 70_000),
    ...(rnd() < 0.5 ? { lo: round2(99 + rnd() * 8) } : {}),
    ...(rnd() < 0.5 ? { hi: round2(103 + rnd() * 8) } : {}),
  };
}

const bars = new Map<number, Bar>();
for (let i = 0; i < SLOTS; i++) if (rnd() < 0.82) bars.set(slotTime(i), randomBar(slotTime(i)));
for (let i = 0; i < 12 && bars.size < 12; i++) bars.set(slotTime(i), randomBar(slotTime(i)));
const data = { version: 1, step: 5, fine: 1, bars };
let prints: BigOrderLike[] = Array.from({ length: 24 }, () => makePrint(slotTime(Math.floor(rnd() * SLOTS)) + Math.floor(rnd() * TF)));
let printsRev = 1;
const cache = new SignalsCache();
const exhaustionOpts = [{ minRows: 3, minStartShare: 0.05, strict: true }, { minRows: 2, minStartShare: 0.02, strict: false, minShrink: 2 }] as const;
const unusualOpts = [{ length: 6, mult: 2 }, { length: 8, mult: 3.5 }] as const;
const bigOpts = [{ cut: false, minUsd: 25_000 }, { cut: true, minUsd: 30_000 }] as const;

// Independent slow oracle for exhaustion: equal price bands with boundary rows split by price.
function oracleExhaustion(bar: Bar, ctx: { step: number; tfMs: number; now: number; sourceNow?: number; replay?: boolean }, options: { minRows: number; minStartShare: number; strict: boolean; minShrink?: number }) {
  const exact = candleExact(bar, ctx), step = ctx.step, bands = Math.max(1, Math.floor(options.minRows));
  const minStartShare = Math.max(0, options.minStartShare), strict = options.strict, minShrink = Math.max(1, options.minShrink ?? 3);
  const map = new Map<number, { bin: number; low: number; buy: number; sell: number; parts?: Map<string, { buy: number; sell: number }> }>();
  for (let i = 0; i < bar.rows.length; i++) {
    const [low, buy, sell] = bar.rows[i]!;
    if (!Number.isFinite(low) || !Number.isFinite(buy) || !Number.isFinite(sell) || !(step > 0)) continue;
    const bin = Math.round(low / step), held = map.get(bin);
    if (!held) map.set(bin, { bin, low, buy, sell });
    else { held.buy += buy; held.sell += sell; if (low < held.low) held.low = low; }
    const parts = bar.parts?.[i];
    if (parts?.length && step > 0) {
      const cell = map.get(bin)!; if (!cell.parts) cell.parts = new Map();
      for (const [id, pb, ps] of parts) { const v = cell.parts.get(id) ?? { buy: 0, sell: 0 }; v.buy += pb; v.sell += ps; cell.parts.set(id, v); }
    }
  }
  const cells = [...map.values()]; const partsChecked = cells.some(c => c.parts && c.parts.size > 0); let total = 0; for (const c of cells) if (c.buy + c.sell > 0) total += c.buy + c.sell;
  if (!(total > 0)) return { exact, judged: true, partsChecked, high: null, low: null };
  const dust = 0.0001 * total;
  let traded = cells.filter(c => c.buy + c.sell > 0 && c.buy + c.sell >= dust);
  if (!traded.length) traded = cells.filter(c => c.buy + c.sell > 0);
  if (!traded.length) return { exact, judged: true, partsChecked, high: null, low: null };
  let totalTraded = 0;
  for (const c of traded) totalTraded += c.buy + c.sell;
  let lo = traded[0]!, hi = traded[0]!; for (const c of traded) { if (c.bin < lo.bin) lo = c; if (c.bin > hi.bin) hi = c; }
  const rows = hi.bin - lo.bin + 1;
  if (!(rows > 1)) return { exact, judged: false, partsChecked, high: null, low: null };
  const span = rows * step, zone = span * 0.15, bw = zone / bands;
  if (!(bw > 0) || bw + 1e-9 < step) return { exact, judged: false, partsChecked, high: null, low: null };
  const side = (fromHigh: boolean, buySide: boolean) => {
    const aggs = new Array<number>(bands).fill(0);
    const coinAggs = new Array<number>(bands).fill(0);
    const byVenue = new Map<string, number[]>();
    const rowsOut: { low: number; buy: number; sell: number }[] = [];
    const top = (hi.bin + 1) * step, bottom = lo.bin * step;
    for (const c of traded) {
      const rl = c.bin * step, rh = rl + step;
      const a = Math.max(0, Math.min(zone, fromHigh ? top - rh : rl - bottom));
      const b = Math.max(0, Math.min(zone, fromHigh ? top - rl : rh - bottom));
      if (!(b > a)) continue;
      rowsOut.push({ low: c.low, buy: c.buy, sell: c.sell });
      for (let k = 0; k < bands; k++) {
        const ov = Math.min(b, (k + 1) * bw) - Math.max(a, k * bw);
        if (!(ov > 0)) continue;
        const bi = bands - 1 - k, frac = ov / step;
        aggs[bi] += (buySide ? c.buy : c.sell) * frac;
        const mid = (c.bin + 0.5) * step;
        if (mid > 0) coinAggs[bi] += ((buySide ? c.buy : c.sell) / mid) * frac;
        if (c.parts) for (const [id, v] of c.parts) {
          let arr = byVenue.get(id); if (!arr) { arr = new Array<number>(bands).fill(0); byVenue.set(id, arr); }
          arr[bi] += (buySide ? v.buy : v.sell) * frac;
        }
      }
    }
    if (!(aggs[0]! >= minStartShare * total)) return null;
    for (let i = 0; i < bands; i++) if (!(aggs[i]! > 0)) return null;
    for (let i = 1; i < bands; i++) if (strict ? !(aggs[i - 1]! > aggs[i]!) : !(aggs[i - 1]! >= aggs[i]!)) return null;
    if (bands > 1 && !(aggs[0]! >= minShrink * aggs[bands - 1]!)) return null;
    if (partsChecked) {
      const totalAg = aggs.reduce((s, v) => s + v, 0); let qualifying = 0;
      for (const arr of byVenue.values()) {
        let good = true;
        for (let i = 0; i < bands; i++) if (!(arr[i]! > 0)) good = false;
        for (let i = 1; good && i < bands; i++) if (strict ? !(arr[i - 1]! > arr[i]!) : !(arr[i - 1]! >= arr[i]!)) good = false;
        if (good) qualifying += arr.reduce((s, v) => s + v, 0);
      }
      if (!(qualifying > 0) || qualifying < 0.5 * totalAg) return null;
    }
    rowsOut.sort((a, b) => fromHigh ? a.low - b.low : b.low - a.low);
    return { rows: rowsOut.map(r => ({ ...r, aggressor: buySide ? r.buy : r.sell })), bands: aggs, coins: coinAggs, total: totalTraded };
  };
  return { exact, judged: true, partsChecked, high: side(true, true), low: side(false, false) };
}

// Oracle for unusual: same baseline window, capped at 3 strongest.
function oracleUnusual(bar: Bar, all: Bar[], ctx: { step: number; tfMs: number; now: number; sourceNow?: number }, opt: { length: number; mult: number }) {
  const cutoff = bar.t - opt.length * 2 * ctx.tfMs;
  const base = all.filter(b => b.t < bar.t && b.t >= cutoff && candleExact(b, ctx)).sort((a, b) => a.t - b.t).slice(-opt.length);
  if (base.length < opt.length) return undefined;
  const vals: number[] = [];
  const bin = (rows: Row[]) => { const m = new Map<number, { low: number; buy: number; sell: number }>(); for (const [low, b, s] of rows) { const k = Math.round(low / ctx.step), v = m.get(k); if (v) { v.buy += b; v.sell += s; if (low < v.low) v.low = low; } else m.set(k, { low, buy: b, sell: s }); } return m; };
  for (const b of base) for (const v of bin(b.rows).values()) { const volume = v.buy + v.sell; if (volume > 0) vals.push(volume); }
  if (vals.length < 12) return undefined;
  const mean = vals.reduce((s, v) => s + v, 0) / vals.length, sd = Math.sqrt(vals.reduce((s, v) => s + (v - mean) ** 2, 0) / vals.length);
  const threshold = mean + opt.mult * sd;
  const flags = [...bin(bar.rows).values()].map(c => ({ low: c.low, volume: c.buy + c.sell, threshold, sigma: sd > 0 ? (c.buy + c.sell - mean) / sd : 0 })).filter(c => c.volume > 0 && c.volume > threshold);
  const kept = flags.sort((a, b) => b.sigma - a.sigma || b.volume - a.volume || a.low - b.low).slice(0, 3).sort((a, b) => a.low - b.low);
  return { exact: candleExact(bar, ctx), cells: kept };
}

function oracleBig(bar: Bar, ctx: { step: number; tfMs: number; now: number; sourceNow?: number; replay?: boolean }, opt: { minUsd: number; cut: boolean }) {
  const exact = candleExact(bar, ctx), cutoff = ctx.replay === true ? ctx.now : Infinity, start = bar.t, end = start + ctx.tfMs;
  const by = new Map<number, { low: number; buy: { count: number; sum: number; largest: number }; sell: { count: number; sum: number; largest: number } }>();
  for (const p of prints) {
    if (!(p.t >= start && p.t < end && p.t <= cutoff)) continue;
    if (!(p.usd > 0 && p.usd >= opt.minUsd)) continue;
    const raw = p.side === 'buy' ? p.lo : p.hi, price = raw !== undefined && raw > 0 ? raw : p.price;
    if (!(price > 0)) continue;
    const low = binOf(price, ctx.step) * ctx.step;
    let row = by.get(low); if (!row) { row = { low, buy: { count: 0, sum: 0, largest: 0 }, sell: { count: 0, sum: 0, largest: 0 } }; by.set(low, row); }
    const s = row[p.side]; s.count++; s.sum += p.usd; if (p.usd > s.largest) s.largest = p.usd;
  }
  const rows = [...by.values()].sort((a, b) => a.low - b.low);
  const markedRows = [...rows].sort((a, b) => (b.buy.sum + b.sell.sum) - (a.buy.sum + a.sell.sum) || a.low - b.low).slice(0, 3).sort((a, b) => a.low - b.low);
  return { exact, cut: opt.cut, rows, markedRows };
}

function checkAt(t: number, ctx: { step: number; tfMs: number; now: number; sourceNow: number; replay?: boolean }, eo: typeof exhaustionOpts[number], xo: typeof unusualOpts[number], bo: typeof bigOpts[number]): void {
  const bar = data.bars.get(t), all = [...data.bars.values()];
  assert.deepEqual(cache.exhaustionAt(data, t, ctx, eo), bar ? exhaustionOf(bar, ctx, eo) : undefined, `exhaustionAt ${t}`);
  assert.deepEqual(cache.exhaustionAt(data, t, ctx, eo), bar ? oracleExhaustion(bar, ctx, eo as never) : undefined, `exhaustion oracle ${t}`);
  assert.deepEqual(cache.unusualAt(data, t, ctx, xo), bar ? unusualOf(bar, all, ctx, xo) : undefined, `unusualAt ${t}`);
  if (bar) assert.deepEqual(cache.unusualAt(data, t, ctx, xo), oracleUnusual(bar, all, ctx, xo), `unusual oracle ${t}`);
  assert.deepEqual(cache.bigOrdersAt(data, t, prints, printsRev, ctx, bo), bar ? bigOrdersOf(prints, bar, ctx, bo) : undefined, `bigOrdersAt ${t}`);
  if (bar) assert.deepEqual(cache.bigOrdersAt(data, t, prints, printsRev, ctx, bo), oracleBig(bar, ctx, bo), `big oracle ${t}`);
  const purePoint = bar ? (pocPathOf([bar], ctx).points[0] ?? null) : undefined;
  assert.deepEqual(cache.pocPointAt(data, t, ctx), purePoint, `pocPointAt ${t}`);
}

function checkMaps(ctx: { step: number; tfMs: number; now: number; sourceNow: number; replay?: boolean }, eo: typeof exhaustionOpts[number], xo: typeof unusualOpts[number], bo: typeof bigOpts[number]): void {
  const times = [...data.bars.keys()].sort((a, b) => a - b), all = [...data.bars.values()];
  const me = cache.exhaustion(data, ctx, eo, times);
  for (const t of times) assert.deepEqual(me.get(t), exhaustionOf(data.bars.get(t)!, ctx, eo));
  const mx = cache.unusual(data, ctx, xo, times);
  for (const t of times) assert.deepEqual(mx.get(t), unusualOf(data.bars.get(t)!, all, ctx, xo));
  const mb = cache.bigOrders(data, prints, printsRev, ctx, bo, times);
  for (const t of times) assert.deepEqual(mb.get(t), bigOrdersOf(prints, data.bars.get(t)!, ctx, bo));
  assert.deepEqual(cache.pocPath(data, ctx, times), pocPathOf(times.map(t => data.bars.get(t)!), ctx));
}

function mutate(kind: number): void {
  const keys = [...data.bars.keys()];
  switch (kind) {
    case 0: { const t = pick(keys), old = data.bars.get(t)!, rows = old.rows.map((r): Row => [...r]); if (rows.length && rnd() < 0.8) { const r = rows[Math.floor(rnd() * rows.length)]!; r[1] = round2(r[1] + rnd() * 2000); r[2] = round2(r[2] + rnd() * 500); } else rows.push([100 + rnd() * 12, round2(rnd() * 500), round2(rnd() * 500)]); const parts = rnd() < 0.3 ? randomParts(rows) : old.parts; data.bars.set(t, { ...old, rows, ...(parts ? { parts } : {}) }); data.version++; break; }
    case 1: { if (keys.length > 2) { data.bars.delete(pick(keys)); data.version++; } break; }
    case 2: { const t = slotTime(Math.floor(rnd() * SLOTS)); if (!data.bars.has(t)) { data.bars.set(t, randomBar(t)); data.version++; } break; }
    case 3: { data.step = pick([1, 5, 10]); data.version++; break; }
    case 4: { const t = pick(keys), old = data.bars.get(t)!; data.bars.set(t, { ...old, rows: old.rows, minutes: pick([0, 3, 5]) }); data.version++; break; }
    case 5: { const next = [...prints]; if (rnd() < 0.4 && next.length) next.splice(Math.floor(rnd() * next.length), 1); else if (rnd() < 0.8) next.splice(Math.floor(rnd() * (next.length + 1)), 0, makePrint(slotTime(Math.floor(rnd() * SLOTS)) + Math.floor(rnd() * TF * 1.3))); else next.reverse(); prints = next; printsRev++; break; }
    case 6: { const t = pick(keys), old = data.bars.get(t)!; data.bars.set(t, { ...old, rows: old.rows, parts: randomParts(old.rows) }); data.version++; break; }
    default: break;
  }
}

test('fuzz: cache equals pure detectors over 3,000 seeded mutations (late trades, drops, gaps, steps, options, replay, minutes-only, prints out of order)', () => {
  const STEPS = 3000;
  let now = T0 + SLOTS * TF + SETTLE;
  for (let step = 0; step < STEPS; step++) {
    if (rnd() < 0.55) mutate(Math.floor(rnd() * 7));
    if (rnd() < 0.35) now = Math.max(T0 - 2 * TF, Math.min(T0 + (SLOTS + 4) * TF, now + pick([-1, 1, 0, 1]) * Math.floor(rnd() * 3 * TF)));
    const sourceNow = rnd() < 0.2 ? now - Math.floor(rnd() * 4 * M1) : now;
    const ctx = { step: data.step, tfMs: TF, now, sourceNow, replay: rnd() < 0.4 };
    const eo = pick(exhaustionOpts), xo = pick(unusualOpts), bo = pick(bigOpts);
    const keys = [...data.bars.keys()];
    for (let k = 0; k < 2; k++) {
      const t = rnd() < 0.15 ? slotTime(Math.floor(rnd() * (SLOTS + 2))) : pick(keys);
      checkAt(t, ctx, eo, xo, bo);
    }
    if (step % 40 === 0) checkMaps(ctx, eo, xo, bo);
  }
  checkMaps({ step: data.step, tfMs: TF, now, sourceNow: now }, exhaustionOpts[0], unusualOpts[1], bigOpts[0]);
});
