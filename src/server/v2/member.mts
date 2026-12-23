import type { IncomingMessage, ServerResponse } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { mcpRefusal, type McpTool, type McpToolResult } from './mcp.mts';
import type { Args } from './mcp-ask.mts';
import type { FromMemberWorker, ToMemberWorker } from './member-worker.mts';

/**
 * A membership for the AI apps on this computer (2026-12-07). A member's own local page hands the recorder its pass, the one that lasts a
 * day, when the person says their AI may use the membership (app/ai-connect/member.ts), and hands over the next one as it renews. The
 * recorder keeps it in memory alone: never on disk, in a log or in an answer, and no route gives it back. The key that renews it never
 * leaves the browser, so a recorder whose page has not been open for a day asks for it to be opened.
 *
 * What a pass opens is decided by this site's servers at every read; the level read from it here only words an answer. Programs on this
 * computer can ask the tools, as they always could: they get answers, never the pass.
 */
export const MEMBER_PATH = '/api/v2/ai-membership';
export const PLUS_LEVEL = 10, DOWNLOAD_LEVEL = 100;
const BODY_BYTES = 8 << 10;
/** An answer takes no longer: AI apps commonly wait a minute. */
const CALL_MS = 50_000;
/** A pass the servers refused is tried again after this long: a refusal can be a passing fault of theirs. */
const REFUSED_MS = 10 * 60_000;
const LONGEST_MS = 25 * 3_600_000;

/** What a pass (`v1.<base64url JSON>.<signature>`) says of its level, or null for anything that is not one. */
export function passLevel(pass: unknown): number | null {
  if (typeof pass !== 'string' || pass.length > 2_000 || !/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(pass)) return null;
  try {
    const o = JSON.parse(Buffer.from(pass.split('.')[1]!, 'base64url').toString('utf8')) as { exp?: unknown; ent?: unknown } | null;
    if (!o || typeof o.exp !== 'number') return null;
    return typeof o.ent === 'number' && Number.isSafeInteger(o.ent) && o.ent > 0 ? o.ent : 0;
  } catch { return null; }
}

export interface MemberStatusBody { connected: boolean; level: number; until: number | null }
/** The thread, or a test's stand-in. */
export interface MemberThread { postMessage(message: ToMemberWorker): void; on(event: 'message', take: (m: FromMemberWorker) => void): unknown; on(event: 'error', take: (error: Error) => void): unknown; on(event: 'exit', take: (code: number) => void): unknown; unref(): void; terminate(): unknown }

/** Where downloads go: a folder of the person's own, so an update or a new copy of the recorder leaves them alone. */
export const downloadsFolder = (): string => process.env.HLM_DOWNLOADS ? path.resolve(process.env.HLM_DOWNLOADS) : path.join(os.homedir(), 'LiquidityMapperData');

function startThread(): MemberThread {
  return new Worker(new URL('./member-worker.mjs', import.meta.url), { workerData: { memberRoot: downloadsFolder() }, resourceLimits: { maxOldGenerationSizeMb: 1_536 } });
}

const error = (status: string, text: string): McpToolResult => ({ text: JSON.stringify({ status, error: text }), isError: true });

export interface MembershipOptions { port?: () => number | null; start?: () => MemberThread; now?: () => number; callMs?: number }

export class Membership {
  #held: { pass: string; level: number; until: number } | null = null;
  /** A pass was held and ran out, or was refused: what the next answer says. */
  #lost: 'expired' | 'refused' | null = null;
  /** The pass the servers refused: the page hands it over again every few minutes, and it changes nothing until there is another. */
  #refused: { pass: string; at: number } | null = null;
  #thread: MemberThread | null = null;
  readonly #waiting = new Map<number, (m: FromMemberWorker) => void>();
  #ids = 0;
  /** A download was under way at the last answer about one; and the thread ended with one under way, which the next question about it is told. */
  #downloading = false;
  #cutShort = false;
  readonly #now: () => number;
  constructor(private readonly options: MembershipOptions = {}) { this.#now = options.now ?? Date.now; }

  /** The pass is no longer good: the thread forgets it, and what it got with it. */
  #drop(why: 'expired' | 'refused' | null): void { this.#held = null; this.#lost = why; this.#thread?.postMessage({ t: 'pass', pass: null }); }
  #live(): { pass: string; level: number; until: number } | null {
    if (this.#held && this.#now() >= this.#held.until) this.#drop('expired');
    return this.#held;
  }
  status(): MemberStatusBody { const held = this.#live(); return { connected: held !== null, level: held?.level ?? 0, until: held?.until ?? null }; }

  connect(pass: string, until: number): void {
    const level = passLevel(pass);
    if (level === null || (this.#refused?.pass === pass && this.#now() < this.#refused.at + REFUSED_MS) || until <= this.#now()) return;
    const same = this.#held?.pass === pass;
    this.#held = { pass, level, until: Math.min(until, this.#now() + LONGEST_MS) };
    this.#lost = null; this.#refused = null;
    if (!same) this.#thread?.postMessage({ t: 'pass', pass });
  }
  /** Taken back: a download under way ends too. */
  disconnect(): void {
    this.#refused = null;
    this.#drop(null);
  }

  /** What waits for the thread is answered. */
  #giveUp(): void {
    const waiting = [...this.#waiting];
    this.#waiting.clear();
    for (const [id, take] of waiting) take({ id, text: JSON.stringify({ error: 'the answer could not be worked out; the call can be tried again' }), isError: true, status: 'internal' });
  }
  #worker(): MemberThread {
    if (this.#thread) return this.#thread;
    const thread = this.#thread = (this.options.start ?? startThread)();
    const gone = (): void => {
      if (this.#thread !== thread) return;
      this.#thread = null;
      if (this.#downloading) { this.#downloading = false; this.#cutShort = true; }
      this.#giveUp();
    };
    thread.on('message', (m: FromMemberWorker) => { const take = this.#waiting.get(m.id); this.#waiting.delete(m.id); take?.(m); });
    thread.on('error', gone);
    thread.on('exit', gone);
    thread.unref();
    if (this.#held) thread.postMessage({ t: 'pass', pass: this.#held.pass });
    return thread;
  }

  /** Why a tool of this level cannot be asked now, or null. */
  refusal(level: number): McpToolResult | null {
    const held = this.#live(), page = `http://127.0.0.1:${this.options.port?.() ?? 8787}`, what = level >= DOWNLOAD_LEVEL ? 'Downloads are part of Inner Circle' : 'This is part of Plus';
    if (!held) {
      if (this.#lost === 'expired') return error('membership_expired', `The membership was connected, but not renewed for a day: the local page renews it while it is open. Open ${page} once, then ask again.`);
      if (this.#lost === 'refused') return error('membership_refused', `The data server did not accept the membership; it may have ended. The Plus button on ${page} says how it stands.`);
      return error('membership_not_connected', `${what}, and no membership is connected to this recorder. A member connects it on ${page}: Plus to log in, then Connect AI. The other tools need none.`);
    }
    if (held.level < level) return error(level >= DOWNLOAD_LEVEL ? 'inner_circle_required' : 'plus_required', level >= DOWNLOAD_LEVEL && held.level >= PLUS_LEVEL ? `${what}; the membership connected here is Plus.` : `${what}; the membership connected here does not include it.`);
    return null;
  }

  #ask(name: string, args: Args, hosted?: true): Promise<FromMemberWorker> {
    const thread = this.#worker(), id = ++this.#ids;
    return new Promise<FromMemberWorker>(resolve => {
      const timer = setTimeout(() => {
        this.#waiting.delete(id);
        resolve({ id, text: JSON.stringify({ status: 'unreachable', error: 'the data server took too long; ask for a shorter window, or try again in a minute' }), isError: true, status: 'unreachable' });
      }, this.options.callMs ?? CALL_MS);
      this.#waiting.set(id, m => { clearTimeout(timer); resolve(m); });
      thread.postMessage({ t: 'call', id, name, args, ...(hosted ? { hosted } : {}) });
    });
  }
  /** A question about a market the site's server records for everyone (hosted-markets.mts): no membership is needed or looked at. */
  async hosted(name: string, args: Args): Promise<McpToolResult> {
    const answer = await this.#ask(name, args, true);
    return { text: answer.text, ...(answer.isError ? { isError: true } : {}) };
  }

  async call(name: string, args: Args, level: number): Promise<McpToolResult> {
    const refused = this.refusal(level);
    if (refused) return refused;
    if (name === 'download_data') this.#cutShort = false;
    else if (this.#cutShort && level === DOWNLOAD_LEVEL) { this.#cutShort = false; return error('failed', 'the download stopped before its end; the days already written stay, and the same download_data goes on after them'); }
    const pass = this.#held!.pass, answer = await this.#ask(name, args);
    if (level === DOWNLOAD_LEVEL && answer.status === '') this.#downloading = answer.text.startsWith('{"state":"running"');
    // A pass the servers refused is not shown to them again for a while: the page hands over another when it has one.
    const refusedNow = answer.status === 'membership_refused' || (answer.status === 'inner_circle_required' && this.#held !== null && this.#held.level >= DOWNLOAD_LEVEL);
    if (refusedNow && this.#held?.pass === pass) { this.#drop('refused'); this.#refused = { pass, at: this.#now() }; return this.refusal(level) ?? { text: answer.text, isError: true }; }
    return { text: answer.text, ...(answer.isError ? { isError: true } : {}) };
  }

  /** `GET` says whether a membership is connected, `POST {pass, until}` connects one, `DELETE` takes it back. */
  readonly route = (req: IncomingMessage, res: ServerResponse): void => {
    const send = (status: number, body: unknown): void => {
      const text = JSON.stringify(body);
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': String(Buffer.byteLength(text)) });
      res.end(text);
    };
    const method = (req.method ?? 'GET').toUpperCase();
    // This computer only, and no other site's page: the door's own rule, whatever the method.
    const refusal = mcpRefusal({ method: 'POST', headers: method === 'POST' ? req.headers : { ...req.headers, 'content-type': 'application/json' }, socket: req.socket });
    if (refusal) { req.resume(); send(refusal.status, { error: refusal.reason }); return; }
    if (method !== 'POST') req.resume();
    if (method === 'GET') { send(200, this.status()); return; }
    if (method === 'DELETE') { this.disconnect(); send(200, this.status()); return; }
    if (method !== 'POST') { send(405, { error: 'GET, POST or DELETE' }); return; }
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => { size += chunk.length; if (size <= BODY_BYTES) chunks.push(chunk); });
    req.on('error', () => { res.destroy(); });
    req.on('end', () => {
      if (size > BODY_BYTES) { send(413, { error: 'too large' }); return; }
      let body: unknown = null;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* not JSON */ }
      const { pass, until } = (body ?? {}) as { pass?: unknown; until?: unknown };
      if (typeof pass !== 'string' || passLevel(pass) === null || typeof until !== 'number' || !Number.isFinite(until)) { send(400, { error: 'not a pass' }); return; }
      this.connect(pass, until);
      send(200, this.status());
    });
  };

  close(): void { void this.#thread?.terminate(); this.#thread = null; this.#held = null; this.#giveUp(); }
}

// ---- The tools as an AI app sees them -----------------------------------------------------------------------------------------------------

const when = { from: { type: 'string', description: 'Start, ISO 8601 UTC (2026-11-21T00:00Z).' }, to: { type: 'string', description: 'End, ISO 8601 UTC. Default now.' } };
const levelProps = {
  traders: { type: 'string', enum: ['everyone', 'profitable', 'losing'], description: 'Whose: every Hyperliquid BTC trader, traders in profit (+PnL), or traders at a loss (-PnL). Default everyone.' },
  kind: { type: 'string', enum: ['liquidations', 'stops', 'take_profits'], description: 'Default liquidations.' },
};
const reads = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };

export function memberTools(member: Pick<Membership, 'call'>): McpTool[] {
  const tool = (name: string, title: string, level: number, description: string, properties: Record<string, unknown>, more: Partial<McpTool> = {}): McpTool => ({
    name, title, description, inputSchema: { type: 'object', properties, additionalProperties: false }, lane: 'members', annotations: reads, ...more, run: args => member.call(name, args, level),
  });
  return [
    tool('get_levels', 'Liquidation levels at a moment', PLUS_LEVEL, 'Plus members. Where Hyperliquid BTC positions would be liquidated, or where their stops and take profits rest, now or at a past moment since 2026-03-25: dollars by distance from the price, and the largest walls.',
      { at: { type: 'string', description: 'The moment, ISO 8601 UTC. Default now.' }, ...levelProps, within_pct: { type: 'number', description: 'How far from the price, in percent (0.25 to 25). Default 10.' } }),
    tool('get_levels_history', 'Liquidation levels over time', PLUS_LEVEL, 'Plus members. How the liquidation levels (or stops, or take profits) within a distance of the price changed over time: dollars below and above, with the most and the least. Half-hourly up to 31 days, four-hourly beyond.',
      { ...when, ...levelProps, within_pct: { type: 'number', description: 'How far from the price, in percent (0.25 to 25). Default 5.' } }),
    tool('get_trader_positions', 'Positions traders opened', PLUS_LEVEL, 'Plus members. How many BTC longs and shorts Hyperliquid traders opened, how many were still open, and at which average entry prices. At most 31 days.',
      { ...when, traders: { ...levelProps.traders, description: 'Traders in profit (+PnL), at a loss (-PnL), or everyone. Default profitable.' } }),
    tool('get_volume_by_price', 'Volume by price', PLUS_LEVEL, 'Plus members. BTC bought and sold at market at each price over a window, added up over 11 markets, since 2026-11-03. At most 31 days. Default the last day.', { ...when }),
    tool('download_data', 'Download recorded data', DOWNLOAD_LEVEL, 'Inner Circle members. Starts a download of recorded data to this computer as CSV files, one a day, to analyse there; answers with the folder, the columns and how to read them. One download at a time; days already downloaded are kept. BTC has every set, the other coins all but book and levels.', {
      set: { type: 'string', enum: ['book', 'flow', 'footprint', 'trades', 'liquidations', 'oi', 'levels'], description: 'flow (default): market buys and sells. footprint: volume at each price (up to 14 days). trades: single large market orders. liquidations. oi: open interest. book: resting orders (large, up to 7 days). levels: liquidation levels by distance from the price, half-hourly (up to 366 days). The others up to 92 days.' },
      coin: { type: 'string', description: 'BTC (default), ETH, SOL, ... (21 coins).' }, from: { type: 'string', description: 'First UTC day, 2026-11-21. Default the last day there is.' }, to: { type: 'string', description: 'Last UTC day, included. Default yesterday.' },
    }, { annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true } }),
    tool('get_download', 'How the download stands', DOWNLOAD_LEVEL, 'Inner Circle members. How the download stands, its folder, files and columns; before any, what is already downloaded.', { wait_seconds: { type: 'integer', minimum: 0, maximum: 25, description: 'Wait up to this long for it to end before answering.' } }, { lane: 'none', annotations: { ...reads, openWorldHint: false } }),
    tool('cancel_download', 'Stop the download', DOWNLOAD_LEVEL, 'Inner Circle members. Stops the download under way; the days already written stay.', {}, { lane: 'none', annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } }),
  ];
}
