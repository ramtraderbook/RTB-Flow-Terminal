import test from 'node:test';
import assert from 'node:assert/strict';
import type { Bar, Row, VenuePart } from '../src/app/footprint/types.ts';
import { SignalsCache } from '../src/app/footprint/signals/cache.ts';
import { unfinishedOf } from '../src/app/footprint/signals/unfinished.ts';
import { exhaustionOf } from '../src/app/footprint/signals/exhaustion.ts';
import { unusualOf } from '../src/app/footprint/signals/unusual.ts';
import { bigOrdersOf, type BigOrderLike } from '../src/app/footprint/signals/big-orders.ts';
import { pocPathOf } from '../src/app/footprint/signals/poc-path.ts';
import type { SignalContext } from '../src/app/footprint/signals/common.ts';

const M1 = 60_000, M5 = 5 * M1, SETTLE = 2 * M1;
const T0 = Date.UTC(2026, 11, 20, 0);
const SLOTS = 26;
const TF = M5;

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; };
}
const rnd = rng(90210);
const pick = <T,>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)]!;
const round2 = (x: number): number => Math.round(x * 100) / 100;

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
  const rows = randomRows();
  const parts = randomParts(rows);
  const minutes = rnd() < 0.15 ? (rnd() < 0.5 ? 0 : 3) : 5;
  return { t, rows, buyUsd: 0, sellUsd: 0, minutes, ...(parts ? { parts } : {}) };
}
function slotTime(i: number): number { return T0 + i * TF; }
function makePrint(t: number): BigOrderLike {
  return {
    t,
    side: rnd() < 0.5 ? 'buy' : 'sell',
    price: round2(100 + rnd() * 12),
    usd: round2(20_000 + rnd() * 70_000),
    ...(rnd() < 0.5 ? { lo: round2(99 + rnd() * 8) } : {}),
    ...(rnd() < 0.5 ? { hi: round2(103 + rnd() * 8) } : {}),
  };
}

const bars = new Map<number, Bar>();
for (let i = 0; i < SLOTS; i++) if (rnd() < 0.82) bars.set(slotTime(i), randomBar(slotTime(i)));
// Guarantee something to compare.
if (bars.size < 8) for (let i = 0; i < 12; i++) bars.set(slotTime(i), randomBar(slotTime(i)));
const data = { version: 1, step: 5, fine: 1, bars };
let prints: BigOrderLike[] = Array.from({ length: 24 }, () => makePrint(slotTime(Math.floor(rnd() * SLOTS)) + Math.floor(rnd() * TF)));
let printsRev = 1;
const cache = new SignalsCache();
const unfinishedOpts = [{ minShare: 0.05 }, { minShare: 0.02, bandShare: 0.15 }] as const;
const exhaustionOpts = [{ minRows: 3, minStartShare: 0.05, strict: true }, { minRows: 2, minStartShare: 0.02, strict: false, minShrink: 2 }] as const;
const unusualOpts = [{ length: 6, mult: 2 }, { length: 8, mult: 3.5 }] as const;
const bigOpts = [{ cut: false, minUsd: 25_000 }, { cut: true, minUsd: 30_000 }] as const;

function checkAt(t: number, ctx: SignalContext, uo: typeof unfinishedOpts[number], eo: typeof exhaustionOpts[number], xo: typeof unusualOpts[number], bo: typeof bigOpts[number]): void {
  const bar = data.bars.get(t);
  const all = [...data.bars.values()];
  assert.deepEqual(cache.unfinishedAt(data, t, ctx, uo), bar ? unfinishedOf(bar, ctx, uo) : undefined, `unfinishedAt ${t}`);
  assert.deepEqual(cache.exhaustionAt(data, t, ctx, eo), bar ? exhaustionOf(bar, ctx, eo) : undefined, `exhaustionAt ${t}`);
  assert.deepEqual(cache.unusualAt(data, t, ctx, xo), bar ? unusualOf(bar, all, ctx, xo) : undefined, `unusualAt ${t}`);
  assert.deepEqual(cache.bigOrdersAt(data, t, prints, printsRev, ctx, bo), bar ? bigOrdersOf(prints, bar, ctx, bo) : undefined, `bigOrdersAt ${t}`);
  assert.deepEqual(cache.pocPointAt(data, t, ctx), bar ? (() => {
    const p = pocPathOf([bar], ctx).points[0];
    return p ?? null;
  })() : undefined, `pocPointAt ${t}`);
}

function checkMaps(times: readonly number[] | undefined, ctx: SignalContext, uo: typeof unfinishedOpts[number], eo: typeof exhaustionOpts[number], xo: typeof unusualOpts[number], bo: typeof bigOpts[number]): void {
  const requested = times ? [...new Set(times)].sort((a, b) => a - b) : [...data.bars.keys()].sort((a, b) => a - b);
  const loaded = requested.filter(t => data.bars.has(t));
  const all = [...data.bars.values()];
  const mu = cache.unfinished(data, ctx, uo, times);
  assert.deepEqual([...mu.keys()].sort((a, b) => a - b), loaded, 'unfinished map keys');
  for (const t of loaded) assert.deepEqual(mu.get(t), unfinishedOf(data.bars.get(t)!, ctx, uo), `unfinished map ${t}`);
  const me = cache.exhaustion(data, ctx, eo, times);
  assert.deepEqual([...me.keys()].sort((a, b) => a - b), loaded, 'exhaustion map keys');
  for (const t of loaded) assert.deepEqual(me.get(t), exhaustionOf(data.bars.get(t)!, ctx, eo), `exhaustion map ${t}`);
  const mx = cache.unusual(data, ctx, xo, times);
  assert.deepEqual([...mx.keys()].sort((a, b) => a - b), loaded, 'unusual map keys');
  for (const t of loaded) assert.deepEqual(mx.get(t), unusualOf(data.bars.get(t)!, all, ctx, xo), `unusual map ${t}`);
  const mb = cache.bigOrders(data, prints, printsRev, ctx, bo, times);
  assert.deepEqual([...mb.keys()].sort((a, b) => a - b), loaded, 'bigOrders map keys');
  for (const t of loaded) assert.deepEqual(mb.get(t), bigOrdersOf(prints, data.bars.get(t)!, ctx, bo), `bigOrders map ${t}`);
  const loadedBars = loaded.map(t => data.bars.get(t)!);
  assert.deepEqual(cache.pocPath(data, ctx, times), pocPathOf(loadedBars, ctx), 'pocPath');
}

function mutate(kind: number): void {
  const keys = [...data.bars.keys()];
  switch (kind) {
    case 0: { // late trade / changed rows
      const t = pick(keys), old = data.bars.get(t)!;
      const rows = old.rows.map((r): Row => [...r]);
      if (rows.length && rnd() < 0.8) {
        const r = rows[Math.floor(rnd() * rows.length)]!;
        r[1] = round2(r[1] + rnd() * 2000); r[2] = round2(r[2] + rnd() * 500);
      } else rows.push([100 + rnd() * 12, round2(rnd() * 500), round2(rnd() * 500)]);
      const parts = rnd() < 0.3 ? randomParts(rows) : old.parts;
      data.bars.set(t, { ...old, rows, ...(parts ? { parts } : {}) });
      data.version++;
      break;
    }
    case 1: { // dropped bar
      if (keys.length > 2) { data.bars.delete(pick(keys)); data.version++; }
      break;
    }
    case 2: { // added bar / gap filled
      const i = Math.floor(rnd() * SLOTS), t = slotTime(i);
      if (!data.bars.has(t)) { data.bars.set(t, randomBar(t)); data.version++; }
      break;
    }
    case 3: { // step change
      data.step = pick([1, 5, 10]);
      data.version++;
      break;
    }
    case 4: { // minutes-only change (same rows)
      const t = pick(keys), old = data.bars.get(t)!;
      data.bars.set(t, { ...old, rows: old.rows, minutes: pick([0, 3, 5]) });
      data.version++;
      break;
    }
    case 5: { // prints out of order
      const next = [...prints];
      const op = rnd();
      if (op < 0.4 && next.length) next.splice(Math.floor(rnd() * next.length), 1);
      else if (op < 0.8) next.splice(Math.floor(rnd() * (next.length + 1)), 0, makePrint(slotTime(Math.floor(rnd() * SLOTS)) + Math.floor(rnd() * TF * 1.3)));
      else next.reverse();
      prints = next; printsRev++;
      break;
    }
    case 6: { // parts-only replacement
      const t = pick(keys), old = data.bars.get(t)!;
      data.bars.set(t, { ...old, rows: old.rows, parts: randomParts(old.rows) });
      data.version++;
      break;
    }
    default: break;
  }
}

test('fuzz: cache equals pure detectors over 3,000 seeded mutations (late trades, drops, gaps, steps, options, replay, minutes-only, prints out of order)', () => {
  const STEPS = 3000;
  let now = T0 + SLOTS * TF + SETTLE;
  for (let step = 0; step < STEPS; step++) {
    if (rnd() < 0.55) mutate(Math.floor(rnd() * 7));
    if (rnd() < 0.35) {
      const maybe = now + pick([-1, 1, 0, 1]) * Math.floor(rnd() * 3 * TF);
      now = Math.max(T0 - 2 * TF, Math.min(T0 + (SLOTS + 4) * TF, maybe));
    }
    const sourceNow = rnd() < 0.2 ? now - Math.floor(rnd() * 4 * M1) : now;
    const ctx: SignalContext = { step: data.step, tfMs: TF, now, sourceNow };
    const uo = pick(unfinishedOpts), eo = pick(exhaustionOpts), xo = pick(unusualOpts), bo = pick(bigOpts);
    const keys = [...data.bars.keys()];
    for (let k = 0; k < 2; k++) {
      const t = rnd() < 0.15 ? slotTime(Math.floor(rnd() * (SLOTS + 2))) : pick(keys);
      checkAt(t, ctx, uo, eo, xo, bo);
    }
    if (step % 40 === 0) {
      const times = rnd() < 0.5 ? undefined : [...keys.slice(0, 10), slotTime(SLOTS + 1), T0 - TF];
      checkMaps(times, ctx, uo, eo, xo, bo);
      // Also check all loaded bars with the same options after a subset call.
      if (times !== undefined) checkMaps(undefined, ctx, uo, eo, xo, bo);
    }
  }
  checkMaps(undefined, { step: data.step, tfMs: TF, now, sourceNow: now }, unfinishedOpts[0], exhaustionOpts[0], unusualOpts[1], bigOpts[0]);
});
