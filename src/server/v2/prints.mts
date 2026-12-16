import { DatabaseSync } from 'node:sqlite';
import { commit } from './slow-log.mts';
import { PrintStream as PrintCore, printContentKey, spanOf, type Print, type PrintsOnly, type PrintStore } from '../../shared/prints.ts';
import type { SummedPrint } from '../../shared/print-sums.ts';

export { PRINT_FLOOR_USD, PRINTS_PER_ANSWER, toWire, type Print, type WirePrint } from '../../shared/prints.ts';

type Row = { t: number; inst: string; side: string; price: number; usd: number; lo: number | null; hi: number | null; n: number | null };
const asPrint = (row: Row): Print | null => {
  if (row.side !== 'buy' && row.side !== 'sell') return null;
  const span = spanOf({ price: row.price, lo: row.lo, hi: row.hi, fills: row.n });
  return { t: row.t, id: row.inst, side: row.side, price: row.price, usd: row.usd, ...(span ? { lo: span.lo, hi: span.hi, n: span.n } : {}) };
};
const COLUMNS = 't, inst, side, price, usd, lo, hi, n';
/**
 * Prints one read of the sums' walk takes, in the order of the `t` index (the order one read of them all gave, so the sums add up as they did):
 * about 30 ms on 8787's store, where the week from $100K in one read took 12 to 15 s (2026-12-05, `Research_Findings.md`).
 */
const SUMMED_PAGE = 2_500;

/** Large market orders in the history database (rows written before orders were rebuilt have no span or fill count). */
export class SqlitePrintStore implements PrintStore {
  readonly #db: DatabaseSync;
  constructor(dbPath: string) {
    this.#db = new DatabaseSync(dbPath);
    this.#db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS prints (t INTEGER NOT NULL, inst TEXT NOT NULL, side TEXT NOT NULL, price REAL NOT NULL, usd REAL NOT NULL); CREATE INDEX IF NOT EXISTS prints_t ON prints(t);');
    // Databases written before orders were rebuilt gain the span and the fill count; their old rows simply have none.
    const columns = new Set((this.#db.prepare('PRAGMA table_info(prints)').all() as { name: string }[]).map(column => column.name));
    for (const [name, type] of [['lo', 'REAL'], ['hi', 'REAL'], ['n', 'INTEGER']] as const) if (!columns.has(name)) this.#db.exec(`ALTER TABLE prints ADD COLUMN ${name} ${type}`);
  }
  load(since: number, limit: number): Print[] {
    const rows = this.#db.prepare(`SELECT ${COLUMNS} FROM prints WHERE t >= ? ORDER BY t DESC LIMIT ?`).all(since, limit) as Row[];
    return rows.reverse().flatMap(row => asPrint(row) ?? []);
  }
  query(from: number, to: number, minUsd: number, limit: number, only?: PrintsOnly): Print[] {
    // The largest matches are the ones kept when there are more than `limit` (the stream's contract; the newest win a tie), put back in time order.
    // `only` is read by the same walk of the window: the sizes and the markets have no index of their own (one would be built on the live table).
    const some = only ? `AND usd < ? AND inst IN (${only.ids.map(() => '?').join(', ')}) ` : '', values = only ? [only.max, ...only.ids] : [];
    const rows = this.#db.prepare(`SELECT ${COLUMNS}, rowid AS r FROM prints WHERE t >= ? AND t < ? AND usd >= ? ${some}ORDER BY usd DESC, t DESC, rowid DESC LIMIT ?`).all(from, to, minUsd, ...values, limit) as (Row & { r: number })[];
    return rows.sort((a, b) => a.t - b.t || a.r - b.r).flatMap(row => asPrint(row) ?? []);
  }
  *summed(since: number, minUsd: number): Iterable<SummedPrint> {
    // Each page starts its range of the index at the last time read: a range from `since` each time read the pages before it again.
    const page = this.#db.prepare('SELECT rowid AS r, t, inst, side, price, usd FROM prints WHERE t >= ? AND usd >= ? AND (t > ? OR rowid > ?) ORDER BY t, rowid LIMIT ?');
    for (let t = since, after = Number.MIN_SAFE_INTEGER; ;) {
      const rows = page.all(t, minUsd, t, after, SUMMED_PAGE) as { r: number; t: number; inst: string; side: string; price: number; usd: number }[];
      for (const row of rows) if (row.side === 'buy' || row.side === 'sell') yield { t: row.t, id: row.inst, side: row.side, price: row.price, usd: row.usd };
      if (rows.length < SUMMED_PAGE) return;
      t = rows[rows.length - 1]!.t; after = rows[rows.length - 1]!.r;
    }
  }
  eachIn(from: number, to: number, take: (print: Print) => void): void {
    // A short stretch at a time (the footprint's lists are filled ten minutes per turn after the server listens): a week from $25K is
    // about 870,000 rows and 12 s in one read, too long to hold the event loop.
    for (const row of this.#db.prepare(`SELECT ${COLUMNS} FROM prints WHERE t >= ? AND t < ?`).all(from, to) as Row[]) { const print = asPrint(row); if (print) take(print); }
  }
  /**
   * Insert missing prints atomically inside one transaction using indexed `[minT, maxT]` multiset deduplication:
   * preserves distinct same-millisecond prints while guaranteeing crash/retry idempotency. Returns only inserted prints.
   */
  insertMissing(rows: readonly Print[]): Print[] {
    if (!rows.length) return [];
    let minT = Infinity, maxT = -Infinity;
    const singleInst = rows[0]!.id;
    let allSameInst = true;
    for (const p of rows) {
      if (p.t < minT) minT = p.t;
      if (p.t > maxT) maxT = p.t;
      if (allSameInst && p.id !== singleInst) allSameInst = false;
    }
    const db = this.#db, committed: Print[] = [];
    const existingStmt = allSameInst
      ? db.prepare(`SELECT ${COLUMNS} FROM prints WHERE t >= ? AND t <= ? AND inst = ?`)
      : db.prepare(`SELECT ${COLUMNS} FROM prints WHERE t >= ? AND t <= ?`);
    const insert = db.prepare('INSERT INTO prints (t, inst, side, price, usd, lo, hi, n) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    db.exec('BEGIN');
    try {
      const existing = new Map<string, number>();
      const found = (allSameInst ? existingStmt.all(minT, maxT, singleInst) : existingStmt.all(minT, maxT)) as Row[];
      for (const row of found) {
        const p = asPrint(row);
        if (!p) continue;
        const k = printContentKey(p);
        existing.set(k, (existing.get(k) ?? 0) + 1);
      }
      for (const p of rows) {
        const k = printContentKey(p), have = existing.get(k) ?? 0;
        if (have > 0) { existing.set(k, have - 1); continue; }
        insert.run(p.t, p.id, p.side, p.price, p.usd, p.lo ?? null, p.hi ?? null, p.n ?? null);
        committed.push(p);
      }
      commit(db, 'prints heal');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    return committed;
  }
  save(rows: Print[], expireBefore: number): void {
    const db = this.#db, insert = db.prepare('INSERT INTO prints (t, inst, side, price, usd, lo, hi, n) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    db.exec('BEGIN');
    try {
      for (const p of rows) insert.run(p.t, p.id, p.side, p.price, p.usd, p.lo ?? null, p.hi ?? null, p.n ?? null);
      db.prepare('DELETE FROM prints WHERE t < ?').run(expireBefore);
      commit(db, 'prints');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  close(): void { this.#db.close(); }
}

/** Large trades across all venues, persisted in SQLite (`dbPath`) or kept in memory when there is none. */
export class PrintStream extends PrintCore {
  /** `defer`: the stored prints are added to the sums through `loading` (`server/v2/start.mts`), not in the constructor. */
  constructor(dbPath: string | null = null, now: () => number = Date.now, defer = false) { super(dbPath ? new SqlitePrintStore(dbPath) : null, now, undefined, undefined, defer); }
}
