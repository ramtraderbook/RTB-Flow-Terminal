import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { Worker } from 'node:worker_threads';
import { WebSocket } from 'ws';
import { createLocalServer } from '../src/server/http.mts';
import { HistoryStore } from '../src/server/history.mts';
import { QuotaLedger } from '../src/core/quota.mts';
import { installV2 } from '../src/server/v2/api.mts';
import { SqliteColumnStore } from '../src/server/v2/store.mts';
import { FlowRecorder } from '../src/server/v2/flow.mts';
import { FootprintRecorder } from '../src/server/v2/footprint.mts';
import { PrintStream } from '../src/server/v2/prints.mts';
import { LiquidationStream } from '../src/server/v2/liquidations.mts';
import { TradeCoverage, recordedMinutes } from '../src/server/v2/coverage.mts';
import { downloadsFolder } from '../src/server/v2/member.mts';
import { mcpTools, type McpData } from '../src/server/v2/mcp-tools.mts';
import { WorkLane } from '../src/server/v2/work-lane.mts';
import { HEAL_LATEST_URL, HEAL_VERIFY_URL, HealFetcher, healHourUrl, type HealFetch } from '../src/server/v2/heal-worker.mts';
import { HEAL_PATH, LocalHealer, inlineHealThread } from '../src/server/v2/healer.mts';
import { DepthRecorder, HOT_MS, RETENTION_MS, type Column } from '../src/shared/recorder.ts';
import { HOUR_MS, decodeHour } from '../src/shared/history-hour.ts';
import { LT_LENGTH } from '../src/shared/lt-sample.ts';
import { SIZE_EDGES, STATS_VERSION, type FootprintMinuteRow, type TradeStats } from '../src/shared/footprint.ts';
import type { FlowMinuteRow } from '../src/shared/flow.ts';
import type { Print } from '../src/shared/prints.ts';
import type { Liquidation } from '../src/shared/liquidations.ts';
import type { CoverageRow } from '../src/shared/coverage.ts';
import { backedKey } from '../src/app/backup.ts';
import { HEAL_KEY, HealMember, isLoopbackOrigin, serverSays } from '../src/app/archive/heal-member.ts';
import { TradeGapCache } from '../src/app/archive/gap-plan.ts';
import { TileGapHealer } from '../src/app/archive/tile-healer.ts';
import { AI_MEMBER_KEY } from '../src/app/ai-connect/member.ts';

const MINUTE = 60_000;
const DAY = 24 * HOUR_MS;
const NOW = Math.floor(Date.UTC(2026, 11, 12, 18, 0, 0) / HOUR_MS) * HOUR_MS;

function makePass(ent: number, exp: number): string {
  const body = Buffer.from(JSON.stringify({ sub: 'member-1', ent, exp }), 'utf8').toString('base64url');
  return `v1.${body}.fakesignature123456`;
}

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

/** Encodes synthetic records into a real `HLMC` v1 binary hour file decodable by `decodeHour`. */
function encodeHourFile(
  hour: number,
  parts: {
    columns?: { inst: string; step: number; col: Column }[];
    flow?: FlowMinuteRow[];
    prints?: Print[];
    liquidations?: Liquidation[];
    footprint?: FootprintMinuteRow[];
    coverage?: CoverageRow[];
  },
): ArrayBuffer {
  const enc = new TextEncoder();
  const records: Uint8Array[] = [];
  const pushRec = (buf: Uint8Array): void => {
    const wrapped = new Uint8Array(4 + buf.byteLength);
    new DataView(wrapped.buffer).setUint32(0, buf.byteLength, true);
    wrapped.set(buf, 4);
    records.push(wrapped);
  };

  // Kind 1: Depth column
  for (const { inst, step, col } of parts.columns ?? []) {
    const id = enc.encode(inst), count = col.bins.length, hasLt = col.lt && col.lt.length === LT_LENGTH && (col.ltN ?? 0) > 0;
    const buf = new Uint8Array(2 + id.length + 24 + count * 12 + 4 + (hasLt ? 128 : 0));
    const v = new DataView(buf.buffer);
    let p = 0;
    v.setUint8(p++, 1); v.setUint8(p++, id.length); buf.set(id, p); p += id.length;
    v.setBigInt64(p, BigInt(col.t), true); p += 8;
    v.setUint32(p, col.n, true); p += 4;
    v.setFloat64(p, step, true); p += 8;
    v.setUint32(p, count, true); p += 4;
    buf.set(new Uint8Array(col.bins.buffer, col.bins.byteOffset, count * 4), p); p += count * 4;
    buf.set(new Uint8Array(col.bid.buffer, col.bid.byteOffset, count * 4), p); p += count * 4;
    buf.set(new Uint8Array(col.ask.buffer, col.ask.byteOffset, count * 4), p); p += count * 4;
    v.setUint32(p, hasLt ? col.ltN! : 0, true); p += 4;
    if (hasLt) buf.set(new Uint8Array(col.lt!.buffer, col.lt!.byteOffset, 128), p);
    pushRec(buf);
  }

  // Kind 2: Flow minute
  for (const r of parts.flow ?? []) {
    const id = enc.encode(r.inst);
    const buf = new Uint8Array(2 + id.length + 8 + 720);
    const v = new DataView(buf.buffer);
    let p = 0;
    v.setUint8(p++, 2); v.setUint8(p++, id.length); buf.set(id, p); p += id.length;
    v.setBigInt64(p, BigInt(r.t), true); p += 8;
    buf.set(new Uint8Array(r.buy.buffer, r.buy.byteOffset, 240), p); p += 240;
    buf.set(new Uint8Array(r.sell.buffer, r.sell.byteOffset, 240), p); p += 240;
    if (r.px) buf.set(new Uint8Array(r.px.buffer, r.px.byteOffset, 240), p);
    pushRec(buf);
  }

  // Kind 3: Liquidation
  for (const l of parts.liquidations ?? []) {
    const id = enc.encode(l.id);
    const buf = new Uint8Array(2 + id.length + 34);
    const v = new DataView(buf.buffer);
    let p = 0;
    v.setUint8(p++, 3); v.setUint8(p++, id.length); buf.set(id, p); p += id.length;
    v.setBigInt64(p, BigInt(l.t), true); p += 8;
    v.setUint8(p++, l.side === 'long' ? 1 : 0);
    v.setFloat64(p, l.price, true); p += 8;
    v.setFloat64(p, l.usd, true); p += 8;
    v.setFloat64(p, l.reported, true); p += 8;
    v.setUint8(p++, l.kind === 'bankruptcy' ? 1 : 0);
    pushRec(buf);
  }

  // Kind 5: Print (written BEFORE footprint, matching hlm-history tape.rs flush order)
  for (const pr of parts.prints ?? []) {
    const id = enc.encode(pr.id);
    const buf = new Uint8Array(2 + id.length + 46);
    const v = new DataView(buf.buffer);
    let p = 0;
    v.setUint8(p++, 5); v.setUint8(p++, id.length); buf.set(id, p); p += id.length;
    v.setBigInt64(p, BigInt(pr.t), true); p += 8;
    v.setUint8(p++, pr.side === 'buy' ? 1 : 0);
    v.setFloat64(p, pr.price, true); p += 8;
    v.setFloat64(p, pr.usd, true); p += 8;
    const span = pr.lo !== undefined && pr.hi !== undefined && pr.n !== undefined && pr.n > 1;
    v.setUint8(p++, span ? 1 : 0);
    v.setFloat64(p, span ? pr.lo! : 0, true); p += 8;
    v.setFloat64(p, span ? pr.hi! : 0, true); p += 8;
    v.setUint32(p, span ? pr.n! : 0, true);
    pushRec(buf);
  }

  // Kind 11: Footprint minute (f32 bins, stats without big — rebuilt by fillListsFromPrints)
  for (const fp of parts.footprint ?? []) {
    const id = enc.encode(fp.inst), count = fp.bins.length, hasStats = fp.stats !== null;
    const n = SIZE_EDGES.length;
    const buf = new Uint8Array(2 + id.length + 20 + count * 20 + 1 + (hasStats ? 8 + 16 * n : 0));
    const v = new DataView(buf.buffer);
    let p = 0;
    v.setUint8(p++, 11); v.setUint8(p++, id.length); buf.set(id, p); p += id.length;
    v.setBigInt64(p, BigInt(fp.t), true); p += 8;
    v.setFloat64(p, fp.step, true); p += 8;
    v.setUint32(p, count, true); p += 4;
    for (const b of fp.bins) {
      v.setInt32(p, b[0], true); p += 4;
      v.setFloat32(p, b[1], true); p += 4;
      v.setFloat32(p, b[2], true); p += 4;
      v.setUint32(p, b[3] ?? 0, true); p += 4;
      v.setUint32(p, b[4] ?? 0, true); p += 4;
    }
    v.setUint8(p++, hasStats ? 1 : 0);
    if (hasStats) {
      v.setUint32(p, fp.stats!.buyN, true); p += 4;
      v.setUint32(p, fp.stats!.sellN, true); p += 4;
      for (let k = 0; k < n; k++) { v.setFloat64(p, fp.stats!.buy[k] ?? 0, true); p += 8; }
      for (let k = 0; k < n; k++) { v.setFloat64(p, fp.stats!.sell[k] ?? 0, true); p += 8; }
    }
    pushRec(buf);
  }

  // Kind 6: Trade coverage stretch
  for (const c of parts.coverage ?? []) {
    const id = enc.encode(c.inst);
    const s0 = c.first ? enc.encode(c.first.id) : new Uint8Array(0);
    const s1 = c.last ? enc.encode(c.last.id) : new Uint8Array(0);
    const buf = new Uint8Array(2 + id.length + 17 + 2 + s0.length + 8 + 2 + s1.length + 8);
    const v = new DataView(buf.buffer);
    let p = 0;
    v.setUint8(p++, 6); v.setUint8(p++, id.length); buf.set(id, p); p += id.length;
    v.setBigInt64(p, BigInt(c.from), true); p += 8;
    v.setBigInt64(p, BigInt(c.to), true); p += 8;
    v.setUint8(p++, c.kind === 'recovered' ? 1 : 0);
    v.setUint8(p++, c.first ? 1 : 0); v.setUint8(p++, s0.length); buf.set(s0, p); p += s0.length;
    v.setBigInt64(p, BigInt(c.first?.t ?? 0), true); p += 8;
    v.setUint8(p++, c.last ? 1 : 0); v.setUint8(p++, s1.length); buf.set(s1, p); p += s1.length;
    v.setBigInt64(p, BigInt(c.last?.t ?? 0), true); p += 8;
    pushRec(buf);
  }

  const total = 16 + records.reduce((s, r) => s + r.byteLength, 0);
  const out = new Uint8Array(total);
  const head = new DataView(out.buffer);
  head.setUint32(0, 0x484c4d43, false);
  head.setUint16(4, 1, true);
  head.setBigInt64(8, BigInt(hour), true);
  let at = 16;
  for (const r of records) { out.set(r, at); at += r.byteLength; }
  return out.buffer;
}

function makeStats(buyTotal: number, sellTotal: number, buyN = 2, sellN = 1): TradeStats {
  const buy = new Array<number>(SIZE_EDGES.length).fill(0);
  const sell = new Array<number>(SIZE_EDGES.length).fill(0);
  if (buyTotal >= 25_000) buy[1] = buyTotal; else buy[0] = buyTotal;
  if (sellTotal >= 25_000) sell[1] = sellTotal; else sell[0] = sellTotal;
  return { buyN, sellN, buy, sell, v: STATS_VERSION };
}

function makeFlow(inst: string, t: number, buySec0: number, sellSec0: number, px0 = 47_800): FlowMinuteRow {
  const buy = new Float32Array(60), sell = new Float32Array(60), px = new Float32Array(60);
  buy[0] = buySec0; sell[0] = sellSec0; px[0] = px0;
  return { inst, t, buy, sell, px };
}

function makeCol(t: number, bins: number[], bid: number[], ask: number[], n = 12, withLt = true): Column {
  const lt = withLt ? Float32Array.from({ length: LT_LENGTH }, (_, i) => 10_000 + i * 100) : undefined;
  return { t, n, bins: new Int32Array(bins), bid: new Float32Array(bid), ask: new Float32Array(ask), ...(lt ? { lt, ltN: n } : {}) };
}

function makeVerifyResponse(status = 200): Response {
  if (status !== 200) return new Response('forbidden', { status });
  const link = '/v1/d/' + 'A'.repeat(43) + '/';
  return new Response(JSON.stringify({ first: NOW - 30 * DAY, through: NOW, link, sets: { cflow: 24 * HOUR_MS } }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

function makeLatestResponse(first: number, last: number, steps: Record<string, number>, trades: string[] = Object.keys(steps)): Response {
  return new Response(JSON.stringify({ v: 1, coin: 'BTC', first, last, open: last + HOUR_MS, steps, trades }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

// =========================================================================================================================================
// 1. Auth, consent isolation, strict 3-URL allowlist, no $100 bleed, no downloads written
// =========================================================================================================================================

test('auth & consent isolation: strict 3-URL allowlist, Bearer ONLY on verify probe, zero MCP member tools, zero downloads created', async () => {
  const dir = makeTempDir('hlm-heal-auth-');
  const dlDir = makeTempDir('hlm-heal-dl-');
  const prevDl = process.env.HLM_DOWNLOADS;
  process.env.HLM_DOWNLOADS = dlDir;
  const dbPath = path.join(dir, 'depth-v2.sqlite');
  const h = NOW - 4 * HOUR_MS;
  const hNext = h + HOUR_MS;
  const hourBuf = encodeHourFile(h, {
    columns: [{ inst: 'binance:BTCUSDT', step: 10, col: makeCol(h + 5 * MINUTE, [4780], [200_000], [150_000]) }],
    flow: [makeFlow('binance:BTCUSDT', h + 5 * MINUTE, 80_000, 40_000)],
    prints: [{ t: h + 5 * MINUTE + 100, id: 'binance:BTCUSDT', side: 'buy', price: 47_800, usd: 80_000 }],
    footprint: [{ inst: 'binance:BTCUSDT', t: h + 5 * MINUTE, step: 0.25, bins: [[191200, 80_000, 40_000, 1, 1]], stats: makeStats(80_000, 40_000, 1, 1) }],
    coverage: [{ inst: 'binance:BTCUSDT', metric: 'trades', from: h, to: h + HOUR_MS, kind: 'live' }],
  });
  const nextBuf = encodeHourFile(hNext, {
    coverage: [{ inst: 'binance:BTCUSDT', metric: 'trades', from: hNext, to: hNext + HOUR_MS, kind: 'live' }],
  });

  const seenCalls: { url: string; auth: string | null; redirect: string | undefined }[] = [];
  const stubFetch: HealFetch = async (url, init) => {
    const hdrs = new Headers(init?.headers);
    seenCalls.push({ url, auth: hdrs.get('authorization'), redirect: init?.redirect });
    if (url === HEAL_VERIFY_URL) return makeVerifyResponse(200);
    if (url === HEAL_LATEST_URL) return makeLatestResponse(h, hNext, { 'binance:BTCUSDT': 10 });
    if (url === healHourUrl(h)) return new Response(hourBuf, { status: 200 });
    if (url === healHourUrl(hNext)) return new Response(nextBuf, { status: 200 });
    throw new Error(`unexpected URL: ${url}`);
  };

  const store = new SqliteColumnStore(dbPath);
  const recorder = new DepthRecorder({ store, now: () => NOW, memoryMs: HOT_MS });
  const flow = new FlowRecorder(dbPath, () => NOW);
  const footprint = new FootprintRecorder(dbPath, () => NOW, HOT_MS);
  const prints = new PrintStream(dbPath, () => NOW);
  const liquidations = new LiquidationStream(dbPath, () => NOW);
  const coverage = new TradeCoverage(dbPath, () => NOW);
  const lane = new WorkLane({ quietMs: 0, parkMs: 0 });

  // Seed one recent live minute so binance:BTCUSDT is tracked on local steps (10 / 0.25).
  recorder.steps.set('binance:BTCUSDT', 10);
  footprint.ingest([{ instrumentId: 'binance:BTCUSDT', tradeId: 'seed-1', side: 'buy', price: 47_800, notionalUsd: 1000, sourceTimestamp: NOW - 5 * MINUTE }]);
  coverage.pass('binance:BTCUSDT', true, NOW - 5 * MINUTE);
  coverage.pass('binance:BTCUSDT', true, NOW - 5 * MINUTE + 1000);

  const healer = new LocalHealer(
    { recorder, flow, footprint, prints, liquidations, coverage, lane },
    { dbPath, now: () => NOW, start: () => inlineHealThread(new HealFetcher(stubFetch)), recheckMs: 0, retryMs: 0, turnRestMs: 0 },
  );

  try {
    // Even with a level-100 Inner Circle pass, healer NEVER calls hours.json or creates download files, and mcpTools without Membership has zero member tools.
    const icPass = makePass(100, NOW + 20 * HOUR_MS);
    healer.connect(icPass, NOW + 48 * HOUR_MS);
    const deadline1 = Date.now() + 3_000;
    while (Date.now() < deadline1 && healer.status().state !== 'done') await new Promise(r => setTimeout(r, 10));

    assert.equal(healer.status().state, 'done');
    assert.equal(healer.status().connected, true);
    assert.ok(healer.status().minutes >= 1);
    assert.equal('pass' in healer.status(), false);
    assert.equal('level' in healer.status(), false);
    assert.equal('link' in healer.status(), false);

    // Assert exact URL allowlist, redirect='error', and Bearer ONLY on HEAL_VERIFY_URL.
    assert.deepEqual(seenCalls.map(c => c.url), [HEAL_VERIFY_URL, HEAL_LATEST_URL, healHourUrl(h), healHourUrl(hNext)]);
    assert.equal(seenCalls[0]!.auth, `Bearer ${icPass}`);
    assert.equal(seenCalls[1]!.auth, null);
    assert.equal(seenCalls[2]!.auth, null);
    assert.equal(seenCalls[3]!.auth, null);
    assert.ok(seenCalls.every(c => c.redirect === 'error'));

    // Assert ZERO files created in downloadsFolder().
    assert.deepEqual(fs.readdirSync(downloadsFolder()), []);

    // Assert mcpTools built without Membership exposes ZERO paid member tools.
    const dummyMcp: McpData = {
      now: () => NOW, coin: 'BTC', keepMs: RETENTION_MS, markets: () => [], recordedMinutes: () => 0, firstMinute: () => null,
      candleMarkets: () => [], candles: () => [], candlesPaced: async () => [], oiMarkets: () => [], oiBars: () => [], oiBarsPaced: async () => [], flowMinutes: () => ({ from: 0, to: 0, instruments: [] }),
      liquidations: async () => [], prints: async () => [], books: () => [],
    };
    const toolNames = mcpTools(dummyMcp).map(t => t.name);
    for (const paid of ['get_levels', 'get_levels_history', 'get_trader_positions', 'get_volume_by_price', 'download_data', 'get_download', 'cancel_download']) {
      assert.equal(toolNames.includes(paid), false, `paid tool ${paid} must not appear without Membership`);
    }

    // Ledger prevents re-fetching the already-healed hour on a second run.
    const callsBefore = seenCalls.length;
    await healer.runNow();
    assert.equal(seenCalls.filter(c => c.url === healHourUrl(h)).length, 1, 'hour must not be refetched once marked in heal_hours');
    assert.ok(seenCalls.length >= callsBefore);

    // 403 refusal drops pass and remembers refusal.
    const badFetch: HealFetch = async url => url === HEAL_VERIFY_URL ? makeVerifyResponse(403) : makeLatestResponse(h, h, {});
    const healer2 = new LocalHealer(
      { recorder, flow, footprint, prints, liquidations, coverage, lane },
      { dbPath: null, now: () => NOW, start: () => inlineHealThread(new HealFetcher(badFetch)), recheckMs: 0, retryMs: 0, turnRestMs: 0 },
    );
    const badPass = makePass(10, NOW + 10 * HOUR_MS);
    healer2.connect(badPass, NOW + 10 * HOUR_MS);
    await new Promise(r => setTimeout(r, 40));
    assert.equal(healer2.status().state, 'refused');
    assert.equal(healer2.status().connected, false);
    healer2.close();
  } finally {
    healer.close(); lane.close(); store.close(); flow.close(); footprint.close(); prints.close(); liquidations.close(); coverage.close();
    if (prevDl === undefined) delete process.env.HLM_DOWNLOADS; else process.env.HLM_DOWNLOADS = prevDl;
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(dlDir, { recursive: true, force: true });
  }
});

test('HealMember is separate from AiMember, excluded from backups, defaults ON, and sends DELETE on toggle-off or logout', async () => {
  assert.notEqual(HEAL_KEY, AI_MEMBER_KEY);
  assert.equal(backedKey(HEAL_KEY), false, 'lmf.heal must never travel in browser backups');

  const storeMap = new Map<string, string>();
  const storage = {
    getItem: (k: string) => storeMap.get(k) ?? null,
    setItem: (k: string, v: string) => { storeMap.set(k, v); },
    removeItem: (k: string) => { storeMap.delete(k); },
  };
  const reqs: { method: string; url: string }[] = [];
  let connected = false;
  const fakeFetch = async (url: string, init?: RequestInit): Promise<Response> => {
    const method = init?.method ?? 'GET';
    reqs.push({ method, url });
    if (method === 'POST') connected = true;
    if (method === 'DELETE') connected = false;
    return new Response(JSON.stringify({ connected, state: connected ? 'done' : 'idle', hours: 1, minutes: 30, lastRun: NOW, lastFrom: null, lastTo: null, error: null }), { status: 200 });
  };
  let curPass: string | null = makePass(10, NOW + 10 * HOUR_MS);
  let curState: 'on' | 'none' = 'on';
  const plusStub = { pass: () => curPass, get passEnds() { return curPass ? NOW + 10 * HOUR_MS : null; }, get state() { return curState; } };
  const hm = new HealMember(plusStub as never, { fetch: fakeFetch, storage, loopback: () => true });
  hm.server(true);

  assert.equal(hm.allowed, true, 'defaults ON for Plus members on local copy');
  await hm.sync();
  assert.equal(reqs.at(-1)?.method, 'POST');
  assert.equal(hm.state.connected, true);

  await hm.set(false);
  assert.equal(hm.allowed, false);
  assert.equal(storeMap.get(HEAL_KEY), '0');
  assert.equal(reqs.at(-1)?.method, 'DELETE');
  assert.equal(hm.state.connected, false);

  // Re-enable, then log out -> sends DELETE
  await hm.set(true);
  assert.equal(reqs.at(-1)?.method, 'POST');
  curPass = null; curState = 'none';
  await hm.sync();
  assert.equal(reqs.at(-1)?.method, 'DELETE');
});

/**
 * A page open on a local recorder, on a clock of its own: every request is written down with its second, and answered as `recorder` says
 * (`old`: no such route; `new`: it has it; `busy`: 503; `down`: nothing answers). `pass(ms)` lets that much time go by.
 */
function openPage(t: TestContext, plus: { state: 'on' | 'none' | 'ended'; pass: string | null }, on = true) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const saved = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = { setTimeout: (f: () => void, ms: number) => setTimeout(f, ms), clearTimeout: (id: number) => clearTimeout(id), addEventListener() {} };
  t.after(() => { (globalThis as { window?: unknown }).window = saved; });
  const page = { recorder: 'new' as 'old' | 'new' | 'busy' | 'down', healing: 'done', held: false, at: 0, asked: [] as string[], listeners: [] as (() => void)[], meanwhile: null as ((kept: Map<string, string>) => void) | null, answer: '', slow: 0 };
  const kept = new Map<string, string>(on ? [] : [[HEAL_KEY, '0']]);
  const stub = { pass: () => plus.pass, get passEnds() { return plus.pass === null ? null : NOW + 10 * HOUR_MS; }, get state() { return plus.state; } };
  const member = new HealMember(stub as never, {
    loopback: () => true, now: () => NOW + page.at,
    storage: { getItem: k => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, v); }, removeItem: k => { kept.delete(k); } },
    fetch: async (_url, init) => {
      const method = String(init.method);
      page.asked.push(`${method} ${page.at / 1000}`);
      page.meanwhile?.(kept);
      if (page.slow) await new Promise<void>(r => { setTimeout(r, page.slow); });
      if (page.answer === 'old') { page.answer = ''; return new Response('{"error":"not found"}', { status: 404 }); }
      if (page.recorder === 'down') throw new TypeError('Failed to fetch');
      if (page.recorder === 'busy') return new Response('{}', { status: 503 });
      if (page.recorder === 'old') return new Response('{"error":"not found"}', { status: 404 });
      if (method === 'POST') page.held = true;
      if (method === 'DELETE') page.held = false;
      return new Response(JSON.stringify({ connected: page.held, state: page.held ? page.healing : 'idle', hours: 0, minutes: 0, lastRun: null, lastFrom: null, lastTo: null, error: null }));
    },
  });
  const settle = async () => { for (let i = 0; i < 4; i++) await new Promise(r => setImmediate(r)); };
  const pass = async (ms: number) => { for (const end = page.at + ms; page.at < end;) { page.at += 1000; t.mock.timers.tick(1000); await settle(); } };
  return { member, page, settle, pass, says: async (heals: boolean) => { member.server(heals); await settle(); }, start: async () => { member.start({ subscribe: (f: () => void) => { page.listeners.push(f); return () => {}; } } as never); await settle(); }, plusChanged: async () => { for (const f of page.listeners) f(); await settle(); } };
}

test('a recorder from before self-healing is never asked: not by a member, nor one logged out, switched off, or logging out (Karl, 2026-12-15)', async t => {
  // The browser writes a red line for every 404: a page newer than its recorder asked one every 20 seconds for as long as it was open.
  for (const [who, plus, on] of [['a member', { state: 'on', pass: makePass(10, NOW + 10 * HOUR_MS) }, true], ['nobody logged in', { state: 'none', pass: null }, true], ['switched off', { state: 'on', pass: makePass(10, NOW + 10 * HOUR_MS) }, false]] as const) {
    await t.test(who, async t => {
      const held = { ...plus } as { state: 'on' | 'none'; pass: string | null }, { member, page, pass, says, start, plusChanged } = openPage(t, held, on);
      page.recorder = 'old';
      await start();
      assert.equal(member.older, false, 'not called old before it has said anything');
      if (plus.state === 'none') await plusChanged();   // the membership looked at again: nobody logged out
      await pass(2_000);
      await says(false);
      await pass(HOUR_MS / 6);
      await says(false);   // its socket came back, the same recorder
      await member.set(false); await member.set(true);
      held.state = 'none'; held.pass = null; await plusChanged();
      await pass(HOUR_MS / 6);
      assert.deepEqual(page.asked, []);
      assert.deepEqual([member.older, member.failed, member.state.connected], [true, false, false], 'said as too old, not as one that failed');
    });
  }
});

test('a recorder that answers 404 although it said it heals is asked once, and once more when another one answers the socket', async t => {
  const { member, page, pass, says, start } = openPage(t, { state: 'on', pass: makePass(10, NOW + 10 * HOUR_MS) });
  page.recorder = 'old';
  await start(); await says(true);
  await pass(6 * HOUR_MS);
  assert.deepEqual(page.asked, ['POST 0'], 'one line in six hours');
  assert.deepEqual([member.older, member.failed], [true, false]);
  page.recorder = 'new'; await says(true);
  assert.deepEqual(page.asked.slice(1), ['POST 21600']);
  assert.ok(member.state.connected && !member.older);
});

test('a 404 ends it at any step: a look is not followed by a hand-over, nor a hand-over by taking it back', async t => {
  await t.test('the look', async t => {
    const { member, page, pass, says, start } = openPage(t, { state: 'on', pass: makePass(10, NOW + 10 * HOUR_MS) });
    await start(); await says(true);
    page.recorder = 'old';
    await pass(HOUR_MS);
    assert.deepEqual(page.asked, ['POST 0', 'GET 180']);
    assert.deepEqual([member.older, member.failed, member.state.connected], [true, false, false]);
  });
  await t.test('the hand-over, switched off in another tab meanwhile', async t => {
    const { member, page, pass, says, start } = openPage(t, { state: 'on', pass: makePass(10, NOW + 10 * HOUR_MS) });
    page.recorder = 'old';
    page.meanwhile = kept => { kept.set(HEAL_KEY, '0'); };
    await start(); await says(true);
    await pass(HOUR_MS);
    assert.deepEqual([page.asked, member.allowed, member.failed], [['POST 0'], false, false]);
  });
});

test('logging out against a recorder that lost the route says so once; one that has it is told, and told again until it answers', async t => {
  for (const [recorder, expected] of [['old', ['DELETE 10']], ['new', ['DELETE 10', 'DELETE 180']], ['down', ['DELETE 10', 'DELETE 180', 'DELETE 200', 'DELETE 220']]] as const) {
    await t.test(recorder, async t => {
      const held = { state: 'on', pass: makePass(10, NOW + 10 * HOUR_MS) } as { state: 'on' | 'none'; pass: string | null };
      const { member, page, pass, says, start, plusChanged } = openPage(t, held);
      await start(); await says(true);
      await pass(10_000);
      assert.deepEqual([page.asked, page.held], [['POST 0'], true]);
      const asked: string[] = page.asked = [];
      page.recorder = recorder;
      held.state = 'none'; held.pass = null; await plusChanged();
      await pass(220_000);   // the next look was due 3 minutes after the first one
      assert.deepEqual(asked, expected);
      assert.deepEqual([member.older, member.failed], [recorder === 'old', recorder === 'down']);
      if (recorder === 'new') assert.equal(page.held, false, 'the pass is gone from the recorder');
      if (recorder === 'down') { page.recorder = 'new'; await pass(20_000); assert.equal(page.held, false, 'told as soon as it answers again'); }
    });
  }
});

test('a recorder that has the route is asked as before: at once, every 3 minutes, every 5 seconds at work, every 20 after a 5xx or no answer', async t => {
  const { member, page, pass, says, start } = openPage(t, { state: 'on', pass: makePass(10, NOW + 10 * HOUR_MS) });
  page.healing = 'running';
  await start();
  assert.deepEqual(page.asked, [], 'waits for the recorder to say what it can do, a moment after the page opens');
  await says(true);
  await pass(12_000);
  assert.deepEqual(page.asked, ['POST 0', 'GET 5', 'GET 10']);
  page.healing = 'done';
  await pass(363_000);
  assert.deepEqual(page.asked.slice(3), ['GET 15', 'GET 195', 'GET 375']);
  for (const trouble of ['busy', 'down'] as const) {
    const at = page.at / 1000, asked: string[] = page.asked = [];
    page.recorder = trouble;
    await pass(220_000);
    assert.ok(member.failed && !member.older, trouble);
    assert.deepEqual(asked.map(x => Number(x.split(' ')[1]) - at), [180, 200, 220], trouble);
    page.recorder = 'new';
    await pass(20_000);
    assert.ok(!member.failed && member.state.connected, 'found again');
  }
});

test('a recorder updated under the open page is found as its socket connects, for self-healing and for AI apps; one that is not changes nothing', async t => {
  const { member, page, settle, pass, start } = openPage(t, { state: 'on', pass: makePass(10, NOW + 10 * HOUR_MS) });
  let again = 0;
  const hear = serverSays(member, { newer: () => { again++; } }), says = async (heals: boolean) => { hear({ heals }); await settle(); };
  page.recorder = 'old';
  await says(false);
  await start();
  for (let i = 0; i < 50; i++) { await says(false); await pass(20_000); }
  assert.deepEqual([page.asked, again], [[], 0], 'a socket that comes and goes costs nothing');
  page.recorder = 'new';
  await says(true);
  await pass(181_000);
  assert.deepEqual([page.asked, again, member.state.connected], [['POST 1000', 'GET 1180'], 1, true]);
  await says(true);
  await pass(60_000);
  assert.deepEqual([page.asked.length, again], [2, 2], 'the same recorder again: looked at when it was due, as before (the AI membership asks only where it met a 404)');
});

test('odd orders of events: a late 404, a word while a look is out, a switch pressed twice before the first word', async t => {
  const member1 = { state: 'on', pass: makePass(10, NOW + 10 * HOUR_MS) } as const;
  await t.test('the 404 of the recorder before, landing after the newer one spoke, is a failure to try again', async t => {
    const { member, page, pass, says, start } = openPage(t, { ...member1 });
    await start(); await says(true);
    page.recorder = 'old'; page.meanwhile = () => { page.meanwhile = null; page.recorder = 'new'; member.server(true); };
    page.answer = 'old';
    await pass(180_000);
    assert.deepEqual([page.asked, member.older, member.failed], [['POST 0', 'GET 180'], false, true]);
    await pass(20_000);
    assert.deepEqual([page.asked.slice(2), member.state.connected], [['GET 200'], true]);
  });
  await t.test('two looks at once end in one clock', async t => {
    const { page, pass, says, start } = openPage(t, { ...member1 });
    page.healing = 'running';
    page.slow = 7_000;   // slower than the wait between two looks at work
    await start(); await says(true); await says(false); await says(true);
    await pass(60_000);
    for (let i = 1; i < page.asked.length; i++) assert.ok(Number(page.asked[i]!.split(' ')[1]) - Number(page.asked[i - 1]!.split(' ')[1]) >= (i < 3 ? 7 : 12), page.asked.join(', '));
  });
  await t.test('off and on again before the first word hands nothing over', async t => {
    const { member, page, says, start } = openPage(t, { ...member1 });
    await start();
    const off = member.set(false), on = member.set(true);
    await off; await on;
    assert.deepEqual(page.asked, []);
    await says(true);
    assert.deepEqual(page.asked, ['POST 0']);
  });
});

test('an older recorder in the place of one that healed, failed or was owed a word: nothing of the one before is kept', async t => {
  const on = () => ({ state: 'on' as const, pass: makePass(10, NOW + 10 * HOUR_MS) });
  await t.test('connected', async t => {
    const { member, page, pass, says, start } = openPage(t, on());
    await start(); await says(true);
    assert.ok(member.state.connected);
    await pass(1_000); await says(false);
    assert.deepEqual([member.older, member.state.connected, member.state.state], [true, false, 'idle']);
    page.held = false;
    await pass(1_000); await says(true);
    assert.deepEqual([page.asked, member.state.connected], [['POST 0', 'POST 2'], true], 'handed over again at once, without a look first');
  });
  for (const [how, word] of [['its word on the socket', true], ['a 404', false]] as const) {
    await t.test(`not answering, then ${how}`, async t => {
      const { member, page, pass, says, start } = openPage(t, on());
      page.recorder = 'busy';
      await start(); await says(true);
      assert.ok(member.failed);
      page.recorder = 'old';
      if (word) await says(false);
      await pass(HOUR_MS);
      assert.deepEqual([page.asked, member.older, member.failed], [word ? ['POST 0'] : ['POST 0', 'GET 20'], true, false]);
    });
  }
  await t.test('switched off while it did not answer', async t => {
    const { member, page, pass, says, start } = openPage(t, on());
    await start(); await says(true);
    page.recorder = 'down'; await member.set(false);
    assert.deepEqual([page.asked, member.failed], [['POST 0', 'DELETE 0'], true]);
    page.held = false; page.recorder = 'old'; await says(false);
    page.recorder = 'new'; await says(true);
    await pass(HOUR_MS);
    assert.equal(page.asked.length, 2, 'the pass went with the recorder that held it');
  });
});

test('what a person takes back is told to a recorder that has not spoken yet, at once', async t => {
  await t.test('logging out', async t => {
    const held = { state: 'on', pass: makePass(10, NOW + 10 * HOUR_MS) } as { state: 'on' | 'none'; pass: string | null };
    const { page, start, pass, plusChanged } = openPage(t, held);
    page.held = true;
    await start(); await pass(3_000);
    held.state = 'none'; held.pass = null; await plusChanged();
    assert.deepEqual([page.asked, page.held], [['DELETE 3'], false]);
  });
  const { member, page, says, start, pass } = openPage(t, { state: 'on', pass: makePass(10, NOW + 10 * HOUR_MS) });
  page.held = true;
  await start();
  await member.set(false);
  assert.deepEqual([page.asked, page.held], [['DELETE 0'], false]);
  await member.set(true); await pass(5_000);
  assert.equal(page.asked.length, 1, 'handing over waits for its word');
  await says(true);
  assert.deepEqual(page.asked.slice(1), ['POST 5']);
});

// =========================================================================================================================================
// 2. Grid-step preservation across restart (depth rebin 20->10, footprint 0.25 exact & 0.25->0.5 collapse & 0.5->0.25 rejected)
// =========================================================================================================================================

test('grid-step preservation across restart: depth rebins 20->10 conserving USD, footprint collapses 0.25->0.5 and rejects coarse-to-fine 0.5->0.25', async () => {
  const dir = makeTempDir('hlm-heal-step-');
  const dbPath = path.join(dir, 'depth-v2.sqlite');
  const h = NOW - 6 * HOUR_MS;
  const m = h + 10 * MINUTE;

  // Live archive has depth step 20 (as on $47.8K BTC), footprint binance 0.25 (fine->coarse 0.5), okx 0.5 (coarse->fine 0.25 REJECTED), bybit unknown (REJECTED).
  const hourBuf = encodeHourFile(h, {
    columns: [
      { inst: 'binance:BTCUSDT', step: 20, col: makeCol(m, [2390, 2391], [100_000, 60_000], [40_000, 80_000], 11, true) },
      { inst: 'bybit:BTCUSDT', step: 20, col: makeCol(m, [2390], [50_000], [50_000], 12, false) },
    ],
    footprint: [
      // binance: local step 0.5, archive step 0.25 -> exact fine-to-coarse collapse (bins 191200 + 191201 -> bin 95600)
      { inst: 'binance:BTCUSDT', t: m, step: 0.25, bins: [[191200, 30_000, 10_000, 2, 1], [191201, 20_000, 15_000, 1, 2]], stats: makeStats(50_000, 25_000, 3, 3) },
      // okx: local step 0.25, archive step 0.5 -> coarse-to-fine MUST BE REFUSED
      { inst: 'okx:BTC-USDT-SWAP', t: m, step: 0.5, bins: [[95600, 40_000, 20_000, 2, 1]], stats: makeStats(40_000, 20_000, 2, 1) },
      // bybit: not tracked locally -> MUST NOT adopt step
      { inst: 'bybit:BTCUSDT', t: m, step: 0.25, bins: [[191200, 10_000, 10_000, 1, 1]], stats: makeStats(10_000, 10_000, 1, 1) },
    ],
    coverage: [
      { inst: 'binance:BTCUSDT', metric: 'trades', from: h, to: h + HOUR_MS, kind: 'live' },
      { inst: 'okx:BTC-USDT-SWAP', metric: 'trades', from: h, to: h + HOUR_MS, kind: 'live' },
      { inst: 'bybit:BTCUSDT', metric: 'trades', from: h, to: h + HOUR_MS, kind: 'live' },
    ],
  });

  const stubFetch: HealFetch = async url => {
    if (url === HEAL_VERIFY_URL) return makeVerifyResponse(200);
    if (url === HEAL_LATEST_URL) return makeLatestResponse(h, h, { 'binance:BTCUSDT': 20, 'okx:BTC-USDT-SWAP': 20, 'bybit:BTCUSDT': 20 });
    if (url === healHourUrl(h)) return new Response(hourBuf, { status: 200 });
    return new Response('404', { status: 404 });
  };

  let store = new SqliteColumnStore(dbPath);
  let recorder = new DepthRecorder({ store, now: () => NOW, memoryMs: HOT_MS });
  let flow = new FlowRecorder(dbPath, () => NOW);
  let footprint = new FootprintRecorder(dbPath, () => NOW, HOT_MS);
  let prints = new PrintStream(dbPath, () => NOW);
  let liquidations = new LiquidationStream(dbPath, () => NOW);
  let coverage = new TradeCoverage(dbPath, () => NOW);
  const lane = new WorkLane({ quietMs: 0, parkMs: 0 });

  // Seed local server steps: binance depth 10, binance footprint 0.5 (price 90k), okx footprint 0.25 (price 47.8k).
  recorder.steps.set('binance:BTCUSDT', 10);
  store.save('binance:BTCUSDT', makeCol(NOW - 10 * MINUTE, [4780], [50_000], [50_000]), 10);
  footprint.ingest([
    { instrumentId: 'binance:BTCUSDT', tradeId: 'b1', side: 'buy', price: 90_000, notionalUsd: 500, sourceTimestamp: NOW - 10 * MINUTE },
    { instrumentId: 'okx:BTC-USDT-SWAP', tradeId: 'o1', side: 'buy', price: 47_800, notionalUsd: 500, sourceTimestamp: NOW - 10 * MINUTE },
  ]);
  // Non-zero ms start proves `legacyBoundaryOf` does not falsely lock out healing on fresh server boots mid-minute.
  coverage.pass('binance:BTCUSDT', true, NOW - 10 * MINUTE + 500);
  coverage.pass('binance:BTCUSDT', true, NOW - 10 * MINUTE + 1500);
  coverage.pass('okx:BTC-USDT-SWAP', true, NOW - 10 * MINUTE + 500);
  coverage.pass('okx:BTC-USDT-SWAP', true, NOW - 10 * MINUTE + 1500);
  footprint.flush(true);
  assert.equal(footprint.step('binance:BTCUSDT'), 0.5);
  assert.equal(footprint.step('okx:BTC-USDT-SWAP'), 0.25);

  const healer = new LocalHealer(
    { recorder, flow, footprint, prints, liquidations, coverage, lane },
    { dbPath, now: () => NOW, start: () => inlineHealThread(new HealFetcher(stubFetch)), recheckMs: 0, retryMs: 0, turnRestMs: 0 },
  );

  try {
    healer.connect(makePass(10, NOW + 10 * HOUR_MS), NOW + 10 * HOUR_MS);
    const dl3 = Date.now() + 3_000;
    while (Date.now() < dl3 && healer.status().state !== 'done') await new Promise(r => setTimeout(r, 15));
    assert.equal(healer.status().state, 'done');

    // Depth: binance rebinned 20 -> 10 conserving total USD (160k bid, 120k ask) and preserving n=11 & LT; bybit NOT created!
    const dCols = recorder.query('binance:BTCUSDT', m, m + MINUTE);
    assert.equal(dCols.length, 1);
    assert.equal(dCols[0]!.n, 11);
    assert.equal(dCols[0]!.ltN, 11);
    assert.equal(dCols[0]!.lt?.length, LT_LENGTH);
    const totalBid = dCols[0]!.bid.reduce((s, v) => s + v, 0);
    const totalAsk = dCols[0]!.ask.reduce((s, v) => s + v, 0);
    assert.ok(Math.abs(totalBid - 160_000) < 1e-2, `bid USD conserved: ${totalBid}`);
    assert.ok(Math.abs(totalAsk - 120_000) < 1e-2, `ask USD conserved: ${totalAsk}`);
    assert.equal(recorder.steps.has('bybit:BTCUSDT'), false, 'unknown depth book must never be created');

    // Footprint: binance collapsed 0.25 -> 0.5 (bins 191200+191201 -> 95600: buy=50k, sell=25k, buyN=3, sellN=3).
    assert.equal(footprint.holds('binance:BTCUSDT', m), true);
    const range = footprint.range(['binance:BTCUSDT'], m, m + MINUTE, null, 0.5);
    assert.equal(range.rows.length, 1);
    assert.equal(range.rows[0]![0], 95600 * 0.5);
    assert.equal(range.rows[0]![1], 50_000);
    assert.equal(range.rows[0]![2], 25_000);
    assert.equal(range.rows[0]![3], 3);
    assert.equal(range.rows[0]![4], 3);

    // OKX coarse-to-fine (0.5 -> 0.25) REFUSED: no footprint row and no coverage!
    assert.equal(footprint.holds('okx:BTC-USDT-SWAP', m), false);
    assert.deepEqual(coverage.covered('okx:BTC-USDT-SWAP', h, h + HOUR_MS), []);

    // Bybit unknown REFUSED: never adopted!
    assert.equal(footprint.step('bybit:BTCUSDT'), undefined);

    // Close and RESTART fresh recorders over the healed SQLite DB to verify restart step stability!
    healer.close(); lane.close(); store.close(); flow.close(); footprint.close(); prints.close(); liquidations.close(); coverage.close();

    store = new SqliteColumnStore(dbPath);
    recorder = new DepthRecorder({ store, now: () => NOW, memoryMs: HOT_MS });
    footprint = new FootprintRecorder(dbPath, () => NOW, HOT_MS);
    assert.equal(recorder.steps.get('binance:BTCUSDT'), 10, 'depth extent() after restart MUST preserve local step 10');
    assert.equal(footprint.step('binance:BTCUSDT'), 0.5, 'footprint rowid order after restart MUST preserve local step 0.5');
    assert.equal(footprint.step('okx:BTC-USDT-SWAP'), 0.25, 'okx step after restart MUST stay 0.25');
    assert.equal(footprint.holds('binance:BTCUSDT', m), true, 'healed footprint persisted cleanly across restart');
    assert.equal(recorder.query('binance:BTCUSDT', m, m + MINUTE).length, 1, 'healed depth persisted cleanly across restart');
  } finally {
    store.close(); footprint.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// =========================================================================================================================================
// 3. Crash/retry idempotency, Binance spot alias safety, replay guard, live coverage protection, legacy recordedMinutes
// =========================================================================================================================================

test('crash/retry idempotency, distinct same-ms prints, PrintSums accuracy, Binance spot alias & legacy recordedMinutes safety', async () => {
  const dir = makeTempDir('hlm-heal-idem-');
  const dbPath = path.join(dir, 'depth-v2.sqlite');
  const h = NOW - 5 * HOUR_MS;
  const m1 = h + 5 * MINUTE;
  const m2 = h + 6 * MINUTE;

  // Two genuinely distinct identical-ms $100K prints in the same minute!
  const dupPrints: Print[] = [
    { t: m1 + 500, id: 'binancespot:BTCUSDT', side: 'buy', price: 47_800, usd: 100_000 },
    { t: m1 + 500, id: 'binancespot:BTCUSDT', side: 'buy', price: 47_800, usd: 100_000 },
  ];
  const liq1: Liquidation = { t: m1 + 700, id: 'binance:BTCUSDT', side: 'long', price: 47_790, usd: 50_000, reported: 47_790, kind: 'fill' };

  const store = new SqliteColumnStore(dbPath);
  const recorder = new DepthRecorder({ store, now: () => NOW, memoryMs: HOT_MS });
  const flow = new FlowRecorder(dbPath, () => NOW);
  const footprint = new FootprintRecorder(dbPath, () => NOW, HOT_MS);
  const prints = new PrintStream(dbPath, () => NOW);
  const liquidations = new LiquidationStream(dbPath, () => NOW);
  const coverage = new TradeCoverage(dbPath, () => NOW);
  const lane = new WorkLane({ quietMs: 0, parkMs: 0 });

  // Seed binance:BTCUSDT:spot (server spot alias!) AND binance:BTCUSDT; also record live coverage at m2 under binancespot:BTCUSDT to test dual-alias veto!
  footprint.ingest([
    { instrumentId: 'binance:BTCUSDT:spot', tradeId: 's1', side: 'buy', price: 47_800, notionalUsd: 500, sourceTimestamp: NOW - 3 * MINUTE },
    { instrumentId: 'binance:BTCUSDT', tradeId: 'b1', side: 'buy', price: 47_800, notionalUsd: 500, sourceTimestamp: NOW - 3 * MINUTE },
  ]);
  coverage.pass('binance:BTCUSDT:spot', true, NOW - 3 * MINUTE + 500);
  coverage.pass('binance:BTCUSDT:spot', true, NOW - 3 * MINUTE + 1500);
  // Legacy footprint row BEFORE any coverage for binance:BTCUSDT at h - 10m: healing h must NOT shift `kept` earlier than h - 10m!
  footprint.ingest([
    { instrumentId: 'binance:BTCUSDT', tradeId: 'legacy-1', side: 'buy', price: 47_800, notionalUsd: 500, sourceTimestamp: h - 10 * MINUTE },
  ]);
  // Live coverage stretch on binance:BTCUSDT starting at m2 (must NEVER be clobbered by healRecovered)
  coverage.pass('binance:BTCUSDT', true, m2);
  coverage.pass('binance:BTCUSDT', true, m2 + 1000);
  coverage.end('binance:BTCUSDT', m2 + 2000);
  // Dual-alias veto: archive alias `binancespot:BTCUSDT` owns m2 -> must veto healing `binance:BTCUSDT:spot` at m2!
  coverage.recovered('binancespot:BTCUSDT', m2, m2 + MINUTE);
  coverage.flush(true);

  const hourBuf = encodeHourFile(h, {
    flow: [
      makeFlow('binancespot:BTCUSDT', m1, 200_000, 0),
      makeFlow('binancespot:BTCUSDT', m2, 999_999, 0),
    ],
    prints: dupPrints,
    liquidations: [liq1],
    footprint: [
      { inst: 'binancespot:BTCUSDT', t: m1, step: 0.25, bins: [[191200, 200_000, 0, 2, 0]], stats: makeStats(200_000, 0, 2, 0) },
      { inst: 'binancespot:BTCUSDT', t: m2, step: 0.25, bins: [[191200, 999_999, 0, 1, 0]], stats: makeStats(999_999, 0, 1, 0) },
      { inst: 'binance:BTCUSDT', t: m1, step: 0.25, bins: [[191200, 50_000, 50_000, 1, 1]], stats: makeStats(50_000, 50_000, 1, 1) },
    ],
    coverage: [
      { inst: 'binancespot:BTCUSDT', metric: 'trades', from: h, to: h + HOUR_MS, kind: 'live' },
      { inst: 'binance:BTCUSDT', metric: 'trades', from: h, to: h + HOUR_MS, kind: 'live' },
    ],
  });

  // Simulate partial crash BEFORE footprint & ledger commit: pre-insert flow, prints, and liquidations once, then run healer!
  const decoded = decodeHour(hourBuf, -Infinity, true)!;
  assert.deepEqual(flow.heal([makeFlow('binance:BTCUSDT:spot', m1, 200_000, 0)]), [m1]);
  assert.equal(prints.heal(dupPrints.map(p => ({ ...p, id: 'binance:BTCUSDT:spot' }))), 2, 'two distinct same-ms prints preserved');
  assert.equal(liquidations.heal([liq1]), 1);
  // Zero fresh / live WS emissions from healing!
  assert.deepEqual(prints.takeFresh(), []);
  assert.deepEqual(liquidations.takeFresh(), []);
  assert.deepEqual(flow.take(), []);
  assert.equal(decoded.rows.prints.length, 2);

  const stubFetch: HealFetch = async url => {
    if (url === HEAL_VERIFY_URL) return makeVerifyResponse(200);
    if (url === HEAL_LATEST_URL) return makeLatestResponse(h, h, { 'binance:BTCUSDT': 10, 'binancespot:BTCUSDT': 10 });
    if (url === healHourUrl(h)) return new Response(hourBuf, { status: 200 });
    return new Response('404', { status: 404 });
  };

  const healer = new LocalHealer(
    { recorder, flow, footprint, prints, liquidations, coverage, lane },
    { dbPath, now: () => NOW, start: () => inlineHealThread(new HealFetcher(stubFetch)), recheckMs: 0, retryMs: 0, turnRestMs: 0 },
  );

  try {
    healer.connect(makePass(10, NOW + 10 * HOUR_MS), NOW + 10 * HOUR_MS);
    const dl3 = Date.now() + 3_000;
    while (Date.now() < dl3 && healer.status().state !== 'done') await new Promise(r => setTimeout(r, 15));
    assert.equal(healer.status().state, 'done');

    // Retry must NOT duplicate prints, whale sums, or liquidations!
    const db = new DatabaseSync(dbPath);
    const pCount = (db.prepare('SELECT COUNT(*) AS c FROM prints WHERE inst = ?').get('binance:BTCUSDT:spot') as { c: number }).c;
    const lCount = (db.prepare('SELECT COUNT(*) AS c FROM liquidations WHERE inst = ?').get('binance:BTCUSDT') as { c: number }).c;
    db.close();
    assert.equal(pCount, 2, 'crash/retry must keep exact 2 prints (zero duplicates)');
    assert.equal(lCount, 1, 'crash/retry must keep exact 1 liquidation (zero duplicates)');

    // Whale VWAP PrintSums counted each print ONCE ($200k total, NOT $400k!).
    const sums = prints.printSums(['binance:BTCUSDT:spot'], m1, m1 + MINUTE, 100_000, MINUTE);
    assert.ok(sums && sums.rows.length === 1);
    assert.equal(sums!.rows[0]![1], 200_000, 'PrintSums must not double-count deduped prints');

    // Binance spot mapped ONLY to `binance:BTCUSDT:spot` (never `binancespot:BTCUSDT`) and VETOED at m2!
    assert.equal(footprint.holds('binance:BTCUSDT:spot', m1), true);
    assert.equal(footprint.holds('binancespot:BTCUSDT', m1), false);
    assert.equal(footprint.holds('binance:BTCUSDT:spot', m2), false, 'dual-alias veto must skip m2');

    // Live coverage stretch at m2 on binance:BTCUSDT stays kind === 'live'!
    const bSpans = coverage.spans('binance:BTCUSDT', h, h + HOUR_MS);
    const liveAtM2 = bSpans.find(s => s.from === m2);
    assert.equal(liveAtM2?.kind, 'live', 'live stretch at m2 must never be overwritten by recovered coverage');

    // Legacy recordedMinutes before h still counted (legacyBoundary protected h - 10m)!
    const recBefore = recordedMinutes(coverage, 'binance:BTCUSDT', h - 15 * MINUTE, h, t => footprint.holds('binance:BTCUSDT', t));
    assert.equal(recBefore, 1, 'legacy pre-coverage minute at h-10m must still count in recordedMinutes');

    // Session replay guard: ownsTradeMinute blocks replay into healed m1, allows unhealed m2!
    assert.equal(healer.ownsTradeMinute('binance:BTCUSDT:spot', m1 + 1000), true);
    assert.equal(healer.ownsTradeMinute('binance:BTCUSDT:spot', m2 + 1000), false);
  } finally {
    healer.close(); lane.close(); store.close(); flow.close(); footprint.close(); prints.close(); liquidations.close(); coverage.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// =========================================================================================================================================
// 4. Memory/Store seam & cache invalidation (depth coldHours/coldLt/merged empty+close, footprint hours/coldHours, flow old/minutes, prints/liqs recent seam)
// =========================================================================================================================================

test('memory/store seam & cache invalidation: cold/hot healing clears cached empties and never hides disk rows', () => {
  const dir = makeTempDir('hlm-heal-seam-');
  const dbPath = path.join(dir, 'depth-v2.sqlite');
  const coldH = NOW - 36 * HOUR_MS; // before HOT_MS (24h)
  const coldM1 = coldH + 2 * MINUTE; // already on disk
  const coldM2 = coldH + 4 * MINUTE; // GAP to heal (< list[0].t)
  const hotStart = NOW - 4 * HOUR_MS; // list[0].t in memory
  const hotGap = NOW - 3 * HOUR_MS + 10 * MINUTE; // GAP to heal (>= list[0].t)

  const store = new SqliteColumnStore(dbPath);
  store.save('binance:BTCUSDT', makeCol(coldM1, [4780], [100_000], [100_000]), 10);
  store.save('binance:BTCUSDT', makeCol(hotStart, [4780], [100_000], [100_000]), 10);
  store.save('binance:BTCUSDT', makeCol(NOW - 2 * HOUR_MS, [4780], [100_000], [100_000]), 10);

  const recorder = new DepthRecorder({ store, now: () => NOW, memoryMs: HOT_MS });
  assert.equal(recorder.columns.get('binance:BTCUSDT')?.[0]?.t, hotStart);

  // Warm ALL caches BEFORE healing so coldHours, coldLt, AND empty merged windows (avg + close) are populated!
  assert.equal(recorder.query('binance:BTCUSDT', coldM2, coldM2 + 2 * MINUTE, 2 * MINUTE, false).length, 0);
  assert.equal(recorder.query('binance:BTCUSDT', coldM2, coldM2 + 2 * MINUTE, 2 * MINUTE, true).length, 0);
  assert.equal(recorder.queryLt('binance:BTCUSDT', coldH, coldH + HOUR_MS, MINUTE, 0).times.length, 1);
  assert.equal(recorder.query('binance:BTCUSDT', hotGap, hotGap + 2 * MINUTE, 2 * MINUTE, false).length, 0);

  // Heal BOTH coldM2 and hotGap!
  const healed = recorder.heal('binance:BTCUSDT', 10, [
    makeCol(coldM2, [4781], [250_000], [250_000]),
    makeCol(hotGap, [4782], [300_000], [300_000]),
  ]);
  assert.deepEqual(healed, [coldM2, hotGap]);

  // Memory seam intact: coldM2 was NOT prepended before hotStart!
  assert.equal(recorder.columns.get('binance:BTCUSDT')?.[0]?.t, hotStart, 'cold heal must NEVER prepend before list[0].t');
  // Hot heal WAS inserted in sorted order into memory!
  assert.ok(recorder.columns.get('binance:BTCUSDT')!.some(c => c.t === hotGap));

  // Previously-cached empty merged windows (avg AND close) and coldLt now immediately return healed data!
  assert.equal(recorder.query('binance:BTCUSDT', coldM2, coldM2 + 2 * MINUTE, 2 * MINUTE, false).length, 1);
  assert.equal(recorder.query('binance:BTCUSDT', coldM2, coldM2 + 2 * MINUTE, 2 * MINUTE, true).length, 1);
  assert.equal(recorder.queryLt('binance:BTCUSDT', coldH, coldH + HOUR_MS, MINUTE, 0).times.length, 2);
  assert.equal(recorder.query('binance:BTCUSDT', hotGap, hotGap + 2 * MINUTE, 2 * MINUTE, false).length, 1);
  // Existing coldM1 on disk was NOT hidden!
  assert.equal(recorder.query('binance:BTCUSDT', coldH, coldH + HOUR_MS).length, 2);

  // Footprint cold/hours cache invalidation
  const fp = new FootprintRecorder(dbPath, () => NOW, HOT_MS);
  fp.ingest([{ instrumentId: 'binance:BTCUSDT', tradeId: 'f0', side: 'buy', price: 47_800, notionalUsd: 1000, sourceTimestamp: hotStart }]);
  fp.flush(true);
  // Build cached empty #hours for coldH
  assert.equal(fp.query('binance:BTCUSDT', coldH, coldH + HOUR_MS, HOUR_MS, 0.25).bars.length, 0);
  const fpHealed = fp.heal([{ inst: 'binance:BTCUSDT', t: coldM2, step: 0.25, bins: [[191200, 75_000, 25_000, 2, 1]], stats: makeStats(75_000, 25_000, 2, 1) }]);
  assert.equal(fpHealed.length, 1);
  const afterFp = fp.query('binance:BTCUSDT', coldH, coldH + HOUR_MS, HOUR_MS, 0.25);
  assert.equal(afterFp.bars.length, 1);
  assert.equal(afterFp.bars[0]!.buyUsd, 75_000);

  // Flow #old (> 36h) vs #minutes (< 36h) split
  const fl = new FlowRecorder(dbPath, () => NOW);
  const oldFlowM = NOW - 40 * HOUR_MS;
  const hotFlowM = NOW - 3 * HOUR_MS;
  assert.deepEqual(fl.heal([makeFlow('binance:BTCUSDT', oldFlowM, 12_000, 4_000), makeFlow('binance:BTCUSDT', hotFlowM, 30_000, 10_000)]), [oldFlowM, hotFlowM]);
  assert.deepEqual(fl.take(), [], 'flow.heal must not emit live #changed seconds');
  assert.equal(fl.minutes(['binance:BTCUSDT'], oldFlowM, oldFlowM + MINUTE).instruments[0]?.buy[0], 12_000);
  assert.equal(fl.frame(['binance:BTCUSDT'], hotFlowM, hotFlowM + MINUTE).instruments[0]?.buy[0], 30_000);

  // Prints & Liquidations #recent[0].t seam
  const ps = new PrintStream(dbPath, () => NOW);
  ps.ingest([{ instrumentId: 'binance:BTCUSDT', tradeId: 'p-live', side: 'buy', price: 47_800, notionalUsd: 50_000, sourceTimestamp: hotStart }]);
  ps.flush();
  assert.equal(ps.heal([
    { t: coldM2, id: 'binance:BTCUSDT', side: 'buy', price: 47_800, usd: 60_000 },
    { t: hotGap, id: 'binance:BTCUSDT', side: 'sell', price: 47_800, usd: 70_000 },
  ]), 2);
  assert.equal(ps.query(coldM2 - MINUTE, NOW).length, 3, 'all three prints (cold disk + live seam + hot memory) visible');

  const ls = new LiquidationStream(dbPath, () => NOW);
  ls.ingest([{ instrumentId: 'binance:BTCUSDT', t: hotStart, side: 'long', price: 47_800, amount: 1, notionalUsd: 47_800, kind: 'fill' }]);
  ls.flush();
  assert.equal(ls.heal([
    { t: coldM2, id: 'binance:BTCUSDT', side: 'short', price: 47_800, usd: 10_000, reported: 47_800, kind: 'fill' },
    { t: hotGap, id: 'binance:BTCUSDT', side: 'long', price: 47_800, usd: 20_000, reported: 47_800, kind: 'fill' },
  ]), 2);
  assert.equal(ls.query(coldM2 - MINUTE, NOW).length, 3);

  store.close(); fp.close(); fl.close(); ps.close(); ls.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

// =========================================================================================================================================
// 5. WorkLane FIFO serialization, TradeGapCache racing invalidation, TileGapHealer invalidation, and live WS `{t:'healed'}` over attachV2
// =========================================================================================================================================

test('WorkLane.enqueue serializes concurrent heal job behind startup jobs without hanging', async () => {
  const lane = new WorkLane({ quietMs: 0, parkMs: 0 });
  const order: string[] = [];
  let queuedHeal: Promise<void> | null = null;
  const startup = lane.run([
    ['startup-a', async turn => {
      order.push('a1');
      // Enqueue heal job mid-turn while startup-a is running!
      queuedHeal = lane.enqueue('heal', async hTurn => {
        order.push('h1');
        await hTurn(0);
        order.push('h2');
      });
      await turn(0);
      order.push('a2');
    }],
    ['startup-b', () => { order.push('b1'); }],
  ]);
  await startup;
  await queuedHeal!;
  assert.deepEqual(order, ['a1', 'a2', 'b1', 'h1', 'h2']);
  lane.close();
});

test('TradeGapCache.invalidateRange evicts final hours and discards racing pre-heal coverage responses', async () => {
  const h = NOW - 4 * HOUR_MS;
  let calls = 0;
  let resolveSlow!: (ans: ReturnType<typeof makeCov>) => void;
  const makeCov = (missing: boolean) => ({
    metric: 'trades' as const,
    from: h,
    to: h + HOUR_MS,
    asOf: NOW,
    instruments: [{
      id: 'binance:BTCUSDT',
      spans: missing ? [] : [[h, h + HOUR_MS] as [number, number]],
      recovered: [],
      seconds: new Array<number>(60).fill(missing ? 0 : 60),
      held: new Array<boolean>(60).fill(!missing),
    }],
  });

  const cache = new TradeGapCache(async () => {
    calls++;
    if (calls === 1) return makeCov(true);
    if (calls === 2) return new Promise(r => { resolveSlow = r; });
    return makeCov(false);
  }, () => NOW);

  // 1. Pinned as final missing
  const g1 = await cache.missing(['binance:BTCUSDT'], h, h + HOUR_MS);
  assert.equal(g1?.isMissing('binance:BTCUSDT', h + MINUTE), true);
  assert.equal(calls, 1);

  // 2. Invalidate range -> pinned final hour evicted!
  cache.invalidateRange(h, h + HOUR_MS, ['binance:BTCUSDT']);
  assert.equal(cache.peekMissing(['binance:BTCUSDT'], h, h + HOUR_MS), null);

  // 3. Start a coverage fetch, then invalidate WHILE it is in flight -> stale answer must NOT be pinned!
  const inflight = cache.missing(['binance:BTCUSDT'], h, h + HOUR_MS);
  cache.invalidateRange(h, h + HOUR_MS, ['binance:BTCUSDT']);
  resolveSlow(makeCov(true));
  const duringRace = await inflight;
  assert.equal(duringRace?.isMissing('binance:BTCUSDT', h + MINUTE), false, 'discarded race must default safe (not missing)');
  assert.equal(cache.peekMissing(['binance:BTCUSDT'], h, h + HOUR_MS), null, 'stale in-flight answer must not be cached');

  // 4. Next fetch sees fresh healed coverage
  const g3 = await cache.missing(['binance:BTCUSDT'], h, h + HOUR_MS);
  assert.equal(calls, 3);
  assert.equal(g3?.isMissing('binance:BTCUSDT', h + MINUTE), false);
});

test('attachV2 end-to-end with mcp=false: POST /api/v2/heal-membership heals SQLite, reports /api/diagnostics, and emits WS {t:"healed"}', async () => {
  const dir = makeTempDir('hlm-heal-e2e-');
  const h = Math.floor((Date.now() - 4 * HOUR_MS) / HOUR_MS) * HOUR_MS;
  const m = h + 10 * MINUTE;
  const hourBuf = encodeHourFile(h, {
    columns: [{ inst: 'binance:BTCUSDT', step: 10, col: makeCol(m, [4780], [180_000], [120_000]) }],
    flow: [makeFlow('binance:BTCUSDT', m, 90_000, 30_000)],
    footprint: [{ inst: 'binance:BTCUSDT', t: m, step: 0.25, bins: [[191200, 90_000, 30_000, 2, 1]], stats: makeStats(90_000, 30_000, 2, 1) }],
    coverage: [{ inst: 'binance:BTCUSDT', metric: 'trades', from: h, to: h + HOUR_MS, kind: 'live' }],
  });
  const stubFetch: HealFetch = async url => {
    if (url === HEAL_VERIFY_URL) return makeVerifyResponse(200);
    if (url === HEAL_LATEST_URL) return makeLatestResponse(h, h, { 'binance:BTCUSDT': 10 });
    if (url === healHourUrl(h)) return new Response(hourBuf, { status: 200 });
    return new Response('404', { status: 404 });
  };

  const app = createLocalServer({
    history: new HistoryStore({ filePath: ':memory:' }),
    quota: new QuotaLedger({ filePath: ':memory:' }),
    persistFixture: false,
  });
  const v2 = installV2(app, {
    dataDir: dir,
    persist: true,
    mcp: false,
    healReadyDelayMs: 0,
    healStart: () => inlineHealThread(new HealFetcher(stubFetch)),
  });
  // Seed tracked local instrument
  v2.recorder.steps.set('binance:BTCUSDT', 10);
  const seedAt = Date.now() - 5 * MINUTE;
  v2.footprint.ingest([{ instrumentId: 'binance:BTCUSDT', tradeId: 'e2e-seed', side: 'buy', price: 47_800, notionalUsd: 500, sourceTimestamp: seedAt }]);
  v2.coverage.pass('binance:BTCUSDT', true, seedAt + 500);
  v2.coverage.pass('binance:BTCUSDT', true, seedAt + 1500);

  let ws: WebSocket | null = null;
  try {
    await new Promise<void>(resolve => app.server.listen(0, '127.0.0.1', resolve));
    const port = (app.server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;

    // Connect a WS client to observe `hello.healRev` and `{ t: 'healed' }` (attach message handler BEFORE awaiting open so synchronous `hello` is captured!)
    const wsEvents: Record<string, unknown>[] = [];
    ws = new WebSocket(`ws://127.0.0.1:${port}/api/v2/ws`);
    ws.on('message', data => {
      if (typeof data === 'string' || (data instanceof Buffer && data[0] === 0x7b)) {
        try { wsEvents.push(JSON.parse(String(data)) as Record<string, unknown>); } catch { /* ignore */ }
      }
    });
    await new Promise<void>((resolve, reject) => {
      ws!.once('open', () => resolve());
      ws!.once('error', reject);
    });

    // POST /api/v2/heal-membership works even when `mcp: false` (HLM_MCP=0)!
    const pass = makePass(10, Date.now() + 12 * HOUR_MS);
    const postRes = await fetch(`${base}${HEAL_PATH}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify({ pass, until: Date.now() + 12 * HOUR_MS }),
    });
    assert.equal(postRes.status, 200);

    // Wait for heal to finish and WS `{ t: 'healed' }` to arrive
    const deadline = Date.now() + 5_000;
    while (Date.now() < deadline) {
      if (v2.healer.status().state === 'done' && wsEvents.some(e => e.t === 'healed')) break;
      await new Promise(r => setTimeout(r, 30));
    }

    assert.equal(v2.healer.status().state, 'done');
    assert.equal(v2.footprint.holds('binance:BTCUSDT', m), true);
    assert.equal(v2.recorder.query('binance:BTCUSDT', m, m + MINUTE).length, 1);

    const hello = wsEvents.find(e => e.t === 'hello');
    assert.equal(hello?.healRev, 0);
    const healedMsg = wsEvents.find(e => e.t === 'healed') as { rev?: number; from?: number; to?: number; ids?: string[] } | undefined;
    assert.ok(healedMsg, 'WS client must receive {t:"healed"} invalidation');
    assert.equal(healedMsg!.rev, 1);
    assert.ok(healedMsg!.ids?.includes('binance:BTCUSDT'));

    // /api/diagnostics includes healer status without pass/link
    const diagRes = await fetch(`${base}/api/diagnostics`);
    assert.equal(diagRes.status, 200);
    const diag = await diagRes.json() as { healer?: Record<string, unknown> };
    assert.equal(diag.healer?.state, 'done');
    assert.equal(diag.healer?.connected, true);
    assert.equal('pass' in (diag.healer ?? {}), false);

    // DELETE /api/v2/heal-membership disconnects cleanly
    const delRes = await fetch(`${base}${HEAL_PATH}`, { method: 'DELETE', headers: { origin: base } });
    assert.equal(delRes.status, 200);
    const delBody = await delRes.json() as { connected: boolean };
    assert.equal(delBody.connected, false);
  } finally {
    ws?.terminate();
    v2.close();
    app.server.closeAllConnections();
    await new Promise<void>(resolve => app.server.close(() => resolve()));
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('TileGapHealer.invalidateRange clears held open gaps once local SQLite heals them', async () => {
  const h = NOW - 4 * HOUR_MS;
  let extendCalls = 0;
  const fakeWorker = () => {
    const w: {
      onmessage: ((ev: { data: unknown }) => void) | null;
      onerror: ((ev: unknown) => void) | null;
      postMessage(msg: { id?: number; type?: string; frame?: unknown }): void;
    } = {
      onmessage: null,
      onerror: null,
      postMessage(msg) {
        if (msg.type === 'extend') {
          extendCalls++;
          queueMicrotask(() => { w.onmessage?.({ data: { type: 'extended', id: msg.id, frame: msg.frame } }); });
        }
      },
    };
    return w;
  };
  const source = {
    kind: 'server' as const,
    columns: async (ids: string[], from: number, to: number, stepMs: number) => ({
      from, to, stepMs,
      instruments: ids.map(id => ({ id, step: 10, times: [], counts: [], samples: [], bins: new Int32Array(0), bid: new Float32Array(0), ask: new Float32Array(0) })),
    }),
  } as never;
  const healer = new TileGapHealer(source, {
    base: 'https://example.invalid',
    now: () => NOW,
    fetch: async () => new Response(JSON.stringify({ tiles: { v: 1, levels: [2, 8], packSpan: 128, first: h, through: h + 2 * HOUR_MS } }), { status: 200 }),
    spawn: fakeWorker as never,
  });
  // First read triggers lazy manifest fetch + registers open gap over [h, h + 1h)
  await (source as { columns: (...args: unknown[]) => Promise<unknown> }).columns(['binance:BTCUSDT'], h, h + HOUR_MS, 2 * MINUTE);
  await new Promise(r => setTimeout(r, 30));
  assert.ok(healer.info !== null, 'manifest loaded for open gap');
  const beforeCalls = extendCalls;
  await (source as { archiveRange: (...args: unknown[]) => Promise<{ instruments: unknown[] }> }).archiveRange(['binance:BTCUSDT'], h, h + HOUR_MS, 2 * MINUTE);
  assert.ok(extendCalls > beforeCalls, 'held open gap caused archiveRange to query worker before invalidation');

  // Now invalidate healed range: open gap MUST be cleared so archiveRange queries zero times!
  healer.invalidateRange(h, h + HOUR_MS, ['binance:BTCUSDT']);
  const afterCalls = extendCalls;
  const arch = await (source as { archiveRange: (...args: unknown[]) => Promise<{ instruments: unknown[] }> }).archiveRange(['binance:BTCUSDT'], h, h + HOUR_MS, 2 * MINUTE);
  assert.equal(extendCalls, afterCalls, 'cleared open gap must not trigger worker archiveRange query');
  assert.equal(arch.instruments.length, 0);
});

// =========================================================================================================================================
// 6. Code-review hardening tests (loopback guard, revocation abort, crash safety, pass rotation, 403/corrupt backoff, minute 59, pending cov, real worker)
// =========================================================================================================================================

test('HealMember strictly blocks non-loopback origins, enforces redirect:error, and immediately aborts in-flight POST on set(false)', async () => {
  assert.equal(isLoopbackOrigin({ hostname: '127.0.0.1' }), true);
  assert.equal(isLoopbackOrigin({ hostname: 'localhost' }), true);
  assert.equal(isLoopbackOrigin({ hostname: '::1' }), true);
  assert.equal(isLoopbackOrigin({ hostname: '192.168.1.42' }), false);
  assert.equal(isLoopbackOrigin({ hostname: 'liquiditymapper.com' }), false);

  const reqs: { method: string; redirect?: RequestRedirect; aborted?: boolean }[] = [];
  let postAborted = false;
  const fakeFetch = async (_url: string, init?: RequestInit): Promise<Response> => {
    const method = init?.method ?? 'GET';
    const entry = { method, redirect: init?.redirect, aborted: false };
    reqs.push(entry);
    if (method === 'POST') {
      return await new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          postAborted = true;
          entry.aborted = true;
          reject(new Error('aborted'));
        });
      });
    }
    return new Response(JSON.stringify({ connected: false, state: 'idle', hours: 0, minutes: 0, lastRun: null, lastFrom: null, lastTo: null, error: null }), { status: 200 });
  };

  const pass = makePass(100, NOW + 10 * HOUR_MS);
  const plusStub = { pass: () => pass, get passEnds() { return NOW + 10 * HOUR_MS; }, get state() { return 'on' as const; } };

  // Non-loopback (e.g. LAN IP) MUST send ZERO requests even when sync() or set(true) is called!
  const lan = new HealMember(plusStub as never, { fetch: fakeFetch, storage: null, loopback: () => false });
  lan.server(true);
  await lan.sync();
  await lan.set(true);
  assert.equal(reqs.length, 0, 'non-loopback origin must never send credentials');

  // Loopback: start slow POST, immediately toggle OFF -> aborts POST and sends DELETE promptly with redirect:'error'
  const local = new HealMember(plusStub as never, { fetch: fakeFetch, storage: null, loopback: () => true });
  local.server(true);
  const slowPost = local.sync();
  await new Promise(r => setTimeout(r, 15));
  await local.set(false);
  await slowPost;
  assert.equal(postAborted, true, 'toggling off must immediately abort an in-flight POST');
  assert.equal(reqs.at(-1)?.method, 'DELETE');
  assert.ok(reqs.every(r => r.redirect === 'error'), 'every credential/revocation request must set redirect:error');
});

test('mid-run pass rotation queues rerun instead of stranding idle, and unexpected errors in runNow never cause unhandled rejections', async () => {
  const dir = makeTempDir('hlm-heal-rot-');
  const dbPath = path.join(dir, 'depth-v2.sqlite');
  const h = NOW - 4 * HOUR_MS;
  const m = h + 10 * MINUTE;
  const hourBuf = encodeHourFile(h, {
    columns: [{ inst: 'binance:BTCUSDT', step: 10, col: makeCol(m, [4780], [50_000], [50_000]) }],
  });

  const verifiedPasses: string[] = [];
  let releaseFirstVerify!: () => void;
  const firstVerifyGate = new Promise<void>(r => { releaseFirstVerify = r; });

  const stubFetch: HealFetch = async (url, init) => {
    if (url === HEAL_VERIFY_URL) {
      const auth = new Headers(init?.headers).get('authorization') ?? '';
      verifiedPasses.push(auth);
      if (verifiedPasses.length === 1) await firstVerifyGate;
      return makeVerifyResponse(200);
    }
    if (url === HEAL_LATEST_URL) return makeLatestResponse(h, h, { 'binance:BTCUSDT': 10 });
    if (url === healHourUrl(h)) return new Response(hourBuf, { status: 200 });
    return new Response('404', { status: 404 });
  };

  const store = new SqliteColumnStore(dbPath);
  const recorder = new DepthRecorder({ store, now: () => NOW, memoryMs: HOT_MS });
  const flow = new FlowRecorder(dbPath, () => NOW);
  const footprint = new FootprintRecorder(dbPath, () => NOW, HOT_MS);
  const prints = new PrintStream(dbPath, () => NOW);
  const liquidations = new LiquidationStream(dbPath, () => NOW);
  const coverage = new TradeCoverage(dbPath, () => NOW);
  const lane = new WorkLane({ quietMs: 0, parkMs: 0 });
  recorder.steps.set('binance:BTCUSDT', 10);

  const healer = new LocalHealer(
    { recorder, flow, footprint, prints, liquidations, coverage, lane },
    { dbPath, now: () => NOW, start: () => inlineHealThread(new HealFetcher(stubFetch)), recheckMs: 0, retryMs: 0, turnRestMs: 0 },
  );

  try {
    const passA = makePass(10, NOW + 8 * HOUR_MS);
    const passB = makePass(10, NOW + 20 * HOUR_MS);
    healer.connect(passA, NOW + 8 * HOUR_MS);
    await new Promise(r => setTimeout(r, 20));
    assert.equal(verifiedPasses.length, 1);

    // Replace pass mid-verify -> MUST queue rerun so pass B verifies and finishes healing!
    healer.connect(passB, NOW + 20 * HOUR_MS);
    releaseFirstVerify();
    const deadline = Date.now() + 3_000;
    while (Date.now() < deadline && healer.status().state !== 'done') await new Promise(r => setTimeout(r, 15));

    assert.equal(healer.status().state, 'done');
    assert.equal(verifiedPasses.includes(`Bearer ${passB}`), true, 'replacement pass B must run verify and heal');
    assert.equal(recorder.query('binance:BTCUSDT', m, m + MINUTE).length, 1);

    // Inject synchronous throw inside planner -> runNow MUST catch and set error without throwing unhandled rejection!
    const origExisting = recorder.existingMinutes.bind(recorder);
    recorder.existingMinutes = () => { throw new Error('SQLITE_IOERR simulated'); };
    const healerErr = new LocalHealer(
      { recorder, flow, footprint, prints, liquidations, coverage, lane },
      { dbPath: null, now: () => NOW, start: () => inlineHealThread(new HealFetcher(stubFetch)), recheckMs: 0, retryMs: 0, turnRestMs: 0 },
    );
    healerErr.connect(passB, NOW + 20 * HOUR_MS);
    await healerErr.runNow();
    const dlErr = Date.now() + 2_000;
    while (Date.now() < dlErr && healerErr.status().state !== 'error') await new Promise(r => setTimeout(r, 15));
    assert.equal(healerErr.status().state, 'error');
    healerErr.close();
    recorder.existingMinutes = origExisting;
  } finally {
    healer.close(); lane.close(); store.close(); flow.close(); footprint.close(); prints.close(); liquidations.close(); coverage.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('HTTP 403 and truncated/corrupt hours back off without blocking newer hours or permanently skipping 403s', async () => {
  const dir = makeTempDir('hlm-heal-403-');
  const dbPath = path.join(dir, 'depth-v2.sqlite');
  const h1 = NOW - 5 * HOUR_MS;
  const h2 = NOW - 4 * HOUR_MS;
  const m1 = h1 + 10 * MINUTE;
  const m2 = h2 + 10 * MINUTE;

  const buf1 = encodeHourFile(h1, { columns: [{ inst: 'binance:BTCUSDT', step: 10, col: makeCol(m1, [4780], [40_000], [40_000]) }] });
  const buf2 = encodeHourFile(h2, { columns: [{ inst: 'binance:BTCUSDT', step: 10, col: makeCol(m2, [4780], [70_000], [70_000]) }] });
  // Truncated buffer MUST be rejected by strict decodeHour(..., true)
  const truncated = buf1.slice(0, buf1.byteLength - 5);
  assert.equal(decodeHour(truncated, -Infinity, true), null, 'strict decodeHour must reject truncated hour files');

  let h1Mode: '403' | '200' = '403';
  let fakeNow = NOW;
  const stubFetch: HealFetch = async url => {
    if (url === HEAL_VERIFY_URL) return makeVerifyResponse(200);
    if (url === HEAL_LATEST_URL) return makeLatestResponse(h1, h2, { 'binance:BTCUSDT': 10 });
    if (url === healHourUrl(h1)) return h1Mode === '403' ? new Response('WAF blocked', { status: 403 }) : new Response(buf1, { status: 200 });
    if (url === healHourUrl(h2)) return new Response(buf2, { status: 200 });
    return new Response('404', { status: 404 });
  };

  const store = new SqliteColumnStore(dbPath);
  const recorder = new DepthRecorder({ store, now: () => fakeNow, memoryMs: HOT_MS });
  const flow = new FlowRecorder(dbPath, () => fakeNow);
  const footprint = new FootprintRecorder(dbPath, () => fakeNow, HOT_MS);
  const prints = new PrintStream(dbPath, () => fakeNow);
  const liquidations = new LiquidationStream(dbPath, () => fakeNow);
  const coverage = new TradeCoverage(dbPath, () => fakeNow);
  const lane = new WorkLane({ quietMs: 0, parkMs: 0 });
  recorder.steps.set('binance:BTCUSDT', 10);

  const healer = new LocalHealer(
    { recorder, flow, footprint, prints, liquidations, coverage, lane },
    { dbPath, now: () => fakeNow, start: () => inlineHealThread(new HealFetcher(stubFetch)), recheckMs: 0, retryMs: 1_000, turnRestMs: 0 },
  );

  try {
    healer.connect(makePass(10, NOW + 10 * HOUR_MS), NOW + 10 * HOUR_MS);
    const dl1 = Date.now() + 3_000;
    while (Date.now() < dl1 && healer.status().state !== 'done') await new Promise(r => setTimeout(r, 15));

    // h2 MUST heal immediately even though h1 returned 403!
    assert.equal(recorder.query('binance:BTCUSDT', m2, m2 + MINUTE).length, 1, 'h2 must not be blocked by h1 403');
    assert.equal(recorder.query('binance:BTCUSDT', m1, m1 + MINUTE).length, 0);

    // Advance past h1 backoff and flip h1 to 200 -> h1 MUST heal (proving 403 was NOT permanently ledgered)!
    h1Mode = '200';
    fakeNow += 5_000;
    await healer.runNow();
    assert.equal(recorder.query('binance:BTCUSDT', m1, m1 + MINUTE).length, 1, 'h1 must heal once transient 403 clears');
  } finally {
    healer.close(); lane.close(); store.close(); flow.close(); footprint.close(); prints.close(); liquidations.close(); coverage.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('minute 59 always merges fuller next-hour copy even when partial copy has stats.big, and defers when h+1 is unsealed', async () => {
  const dir = makeTempDir('hlm-heal-m59-');
  const dbPath = path.join(dir, 'depth-v2.sqlite');
  const h = NOW - 4 * HOUR_MS;
  const hNext = h + HOUR_MS;
  const m58 = h + 58 * MINUTE;
  const m59 = h + 59 * MINUTE;

  // h has partial minute-59 footprint WITH a valid stats.big: [] (20k buy); hNext has fuller minute-59 copy (80k buy + $50k print)!
  const bufH = encodeHourFile(h, {
    footprint: [
      { inst: 'binance:BTCUSDT', t: m58, step: 0.25, bins: [[191200, 10_000, 0, 1, 0]], stats: { ...makeStats(10_000, 0, 1, 0), big: [] } },
      { inst: 'binance:BTCUSDT', t: m59, step: 0.25, bins: [[191200, 20_000, 0, 1, 0]], stats: { ...makeStats(20_000, 0, 1, 0), big: [] } },
    ],
    coverage: [{ inst: 'binance:BTCUSDT', metric: 'trades', from: h, to: h + HOUR_MS, kind: 'live' }],
  });
  const bufNext = encodeHourFile(hNext, {
    prints: [{ t: m59 + 45_000, id: 'binance:BTCUSDT', side: 'buy', price: 47_800, usd: 50_000 }],
    footprint: [
      { inst: 'binance:BTCUSDT', t: m59, step: 0.25, bins: [[191200, 80_000, 0, 2, 0]], stats: { ...makeStats(80_000, 0, 2, 0), big: [50_000] } },
    ],
    coverage: [{ inst: 'binance:BTCUSDT', metric: 'trades', from: hNext, to: hNext + HOUR_MS, kind: 'live' }],
  });

  let manifestLast = h; // First run: hNext NOT sealed yet -> m59 MUST be deferred!
  const stubFetch: HealFetch = async url => {
    if (url === HEAL_VERIFY_URL) return makeVerifyResponse(200);
    if (url === HEAL_LATEST_URL) return makeLatestResponse(h, manifestLast, { 'binance:BTCUSDT': 10 });
    if (url === healHourUrl(h)) return new Response(bufH, { status: 200 });
    if (url === healHourUrl(hNext)) return new Response(bufNext, { status: 200 });
    return new Response('404', { status: 404 });
  };

  const store = new SqliteColumnStore(dbPath);
  const recorder = new DepthRecorder({ store, now: () => NOW, memoryMs: HOT_MS });
  const flow = new FlowRecorder(dbPath, () => NOW);
  const footprint = new FootprintRecorder(dbPath, () => NOW, HOT_MS);
  const prints = new PrintStream(dbPath, () => NOW);
  const liquidations = new LiquidationStream(dbPath, () => NOW);
  const coverage = new TradeCoverage(dbPath, () => NOW);
  const lane = new WorkLane({ quietMs: 0, parkMs: 0 });
  footprint.ingest([{ instrumentId: 'binance:BTCUSDT', tradeId: 'm59-seed', side: 'buy', price: 47_800, notionalUsd: 500, sourceTimestamp: NOW - 5 * MINUTE }]);
  coverage.pass('binance:BTCUSDT', true, NOW - 5 * MINUTE + 250);
  coverage.pass('binance:BTCUSDT', true, NOW - 5 * MINUTE + 1250);

  const healer = new LocalHealer(
    { recorder, flow, footprint, prints, liquidations, coverage, lane },
    { dbPath, now: () => NOW, start: () => inlineHealThread(new HealFetcher(stubFetch)), recheckMs: 0, retryMs: 0, turnRestMs: 0 },
  );

  try {
    healer.connect(makePass(10, NOW + 10 * HOUR_MS), NOW + 10 * HOUR_MS);
    const dl1 = Date.now() + 3_000;
    while (Date.now() < dl1 && healer.status().state !== 'done') await new Promise(r => setTimeout(r, 15));

    // m58 healed, m59 DEFERRED because hNext wasn't sealed yet!
    assert.equal(footprint.holds('binance:BTCUSDT', m58), true);
    assert.equal(footprint.holds('binance:BTCUSDT', m59), false, 'minute 59 must be deferred until h+1 is sealed');

    // Now hNext seals -> second run merges fuller 80k copy + late print into m59!
    manifestLast = hNext;
    await healer.runNow();
    assert.equal(footprint.holds('binance:BTCUSDT', m59), true);
    const range = footprint.range(['binance:BTCUSDT'], m59, m59 + MINUTE, null, 0.25);
    assert.equal(range.rows[0]![1], 80_000, 'minute 59 must merge fuller 80k copy from h+1 even though h had stats.big');
    assert.equal(prints.query(m59, m59 + MINUTE).length, 1, 'late print in h+1 for minute 59 must be persisted');
  } finally {
    healer.close(); lane.close(); store.close(); flow.close(); footprint.close(); prints.close(); liquidations.close(); coverage.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('crash between footprint.heal and coverage.healRecovered repairs coverage on restart, per-scope ledger backfills later venues, and healRev persists', async () => {
  const dir = makeTempDir('hlm-heal-covcrash-');
  const dbPath = path.join(dir, 'depth-v2.sqlite');
  const h = NOW - 4 * HOUR_MS;
  const m = h + 10 * MINUTE;

  const hourBuf = encodeHourFile(h, {
    footprint: [
      { inst: 'binance:BTCUSDT', t: m, step: 0.25, bins: [[191200, 60_000, 40_000, 2, 1]], stats: makeStats(60_000, 40_000, 2, 1) },
      { inst: 'okx:BTC-USDT-SWAP', t: m, step: 0.25, bins: [[191200, 30_000, 10_000, 1, 1]], stats: makeStats(30_000, 10_000, 1, 1) },
    ],
    coverage: [
      { inst: 'binance:BTCUSDT', metric: 'trades', from: h, to: h + HOUR_MS, kind: 'live' },
      { inst: 'okx:BTC-USDT-SWAP', metric: 'trades', from: h, to: h + HOUR_MS, kind: 'live' },
    ],
  });
  const stubFetch: HealFetch = async url => {
    if (url === HEAL_VERIFY_URL) return makeVerifyResponse(200);
    if (url === HEAL_LATEST_URL) return makeLatestResponse(h, h, { 'binance:BTCUSDT': 10, 'okx:BTC-USDT-SWAP': 10 });
    if (url === healHourUrl(h)) return new Response(hourBuf, { status: 200 });
    return new Response('404', { status: 404 });
  };

  let store = new SqliteColumnStore(dbPath);
  let recorder = new DepthRecorder({ store, now: () => NOW, memoryMs: HOT_MS });
  let flow = new FlowRecorder(dbPath, () => NOW);
  let footprint = new FootprintRecorder(dbPath, () => NOW, HOT_MS);
  let prints = new PrintStream(dbPath, () => NOW);
  let liquidations = new LiquidationStream(dbPath, () => NOW);
  let coverage = new TradeCoverage(dbPath, () => NOW);
  let lane = new WorkLane({ quietMs: 0, parkMs: 0 });

  // Only binance tracked initially; inject failure on coverage.healRecovered AFTER footprint commits!
  footprint.ingest([{ instrumentId: 'binance:BTCUSDT', tradeId: 'c1', side: 'buy', price: 47_800, notionalUsd: 500, sourceTimestamp: NOW - 5 * MINUTE }]);
  coverage.pass('binance:BTCUSDT', true, NOW - 5 * MINUTE + 300);
  coverage.pass('binance:BTCUSDT', true, NOW - 5 * MINUTE + 1300);
  footprint.flush(true);
  coverage.flush(true);

  const origHealCov = coverage.healRecovered.bind(coverage);
  coverage.healRecovered = () => { throw new Error('simulated crash between footprint and coverage'); };

  const healer1 = new LocalHealer(
    { recorder, flow, footprint, prints, liquidations, coverage, lane },
    { dbPath, now: () => NOW, start: () => inlineHealThread(new HealFetcher(stubFetch)), recheckMs: 0, retryMs: 0, turnRestMs: 0 },
  );

  healer1.connect(makePass(10, NOW + 10 * HOUR_MS), NOW + 10 * HOUR_MS);
  const dl1 = Date.now() + 3_000;
  while (Date.now() < dl1 && healer1.status().state !== 'error') await new Promise(r => setTimeout(r, 15));

  assert.equal(healer1.status().state, 'error');
  assert.equal(footprint.holds('binance:BTCUSDT', m), true, 'footprint committed before simulated coverage crash');
  assert.deepEqual(coverage.covered('binance:BTCUSDT', m, m + MINUTE), [], 'coverage missing after simulated crash');
  coverage.healRecovered = origHealCov;
  healer1.close(); lane.close(); store.close(); flow.close(); footprint.close(); prints.close(); liquidations.close(); coverage.close();

  // Simulate full process RESTART + second venue (okx) becoming tracked later!
  store = new SqliteColumnStore(dbPath);
  recorder = new DepthRecorder({ store, now: () => NOW, memoryMs: HOT_MS });
  flow = new FlowRecorder(dbPath, () => NOW);
  footprint = new FootprintRecorder(dbPath, () => NOW, HOT_MS);
  prints = new PrintStream(dbPath, () => NOW);
  liquidations = new LiquidationStream(dbPath, () => NOW);
  coverage = new TradeCoverage(dbPath, () => NOW);
  lane = new WorkLane({ quietMs: 0, parkMs: 0 });
  footprint.ingest([{ instrumentId: 'okx:BTC-USDT-SWAP', tradeId: 'o1', side: 'buy', price: 47_800, notionalUsd: 500, sourceTimestamp: NOW - 5 * MINUTE }]);
  coverage.pass('okx:BTC-USDT-SWAP', true, NOW - 5 * MINUTE + 300);
  coverage.pass('okx:BTC-USDT-SWAP', true, NOW - 5 * MINUTE + 1300);

  const healer2 = new LocalHealer(
    { recorder, flow, footprint, prints, liquidations, coverage, lane },
    { dbPath, now: () => NOW, start: () => inlineHealThread(new HealFetcher(stubFetch)), recheckMs: 0, retryMs: 0, turnRestMs: 0 },
  );
  try {
    const revBefore = healer2.rev;
    healer2.connect(makePass(10, NOW + 10 * HOUR_MS), NOW + 10 * HOUR_MS);
    const dl2 = Date.now() + 3_000;
    while (Date.now() < dl2 && healer2.status().state !== 'done') await new Promise(r => setTimeout(r, 15));

    assert.equal(healer2.status().state, 'done');
    assert.ok(coverage.covered('binance:BTCUSDT', m, m + MINUTE).length > 0, 'pending coverage MUST be repaired automatically across restart');
    assert.equal(footprint.holds('okx:BTC-USDT-SWAP', m), true, 'per-scope ledger MUST backfill newly tracked venue for already-visited hour');
    assert.ok(healer2.rev > revBefore, 'durable healRev must increment monotonically across restart');
  } finally {
    healer2.close(); lane.close(); store.close(); flow.close(); footprint.close(); prints.close(); liquidations.close(); coverage.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('real compiled heal-worker thread boots from emitted path, rejects invalid hour without crashing, and terminates cleanly', async () => {
  const workerUrl = new URL('../src/server/v2/heal-worker.mjs', import.meta.url);
  const worker = new Worker(workerUrl, { workerData: { healWorker: true } });
  try {
    const reply = await new Promise<{ id: number; t: string; ok: boolean; status?: string }>((resolve, reject) => {
      worker.once('message', resolve);
      worker.once('error', reject);
      worker.postMessage({ t: 'hour', id: 1, hour: 12345 }); // non-hour-aligned -> rejected cleanly as corrupt without network I/O
    });
    assert.equal(reply.id, 1);
    assert.equal(reply.t, 'hour');
    assert.equal(reply.ok, false);
    assert.equal(reply.status, 'corrupt');
  } finally {
    await worker.terminate();
  }
});
