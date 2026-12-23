import { createHash } from 'node:crypto';
import { closeSync, fstatSync, openSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DAY_MS } from './build-tiles.mts';
import { ARCHIVE_POINTER, missing, readArchiveStatus, SNAPSHOTS, type PublishedArchive } from './location.mts';
import { utcDay } from './publish.mts';
import { writeOrderflowFiles } from '../orderflow/chart-writer.mts';
import { decodeOrderDay, type OrderflowDay } from '../orderflow/day.mts';
import { ORDER_INPUT, orderDays, readOrderDay } from '../orderflow/publish.mts';

export interface OrderflowCheckDay { day: string; issues: string[] }
export interface OrderflowCheckReport {
  status: 'complete' | 'incomplete' | 'changed' | 'unable';
  total: number; first: string; last: string; compared: number;
  incomplete: OrderflowCheckDay[]; error?: string;
}
export interface OrderflowCheckOptions { maxDays?: number }
const sha = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const errorText = (error: unknown): string => error instanceof Error ? error.message : String(error);
/** Format the report as the CLI's stable result lines. */
export function formatOrderflowCheck(report: OrderflowCheckReport): string[] {
  if (report.status === 'complete') return [`Order-flow check: complete, ${report.total} days (${report.first} -> ${report.last}), ${report.compared} compared in full`];
  if (report.status === 'incomplete') return [
    ...report.incomplete.map(day => `Order-flow check: ${day.day}: ${day.issues.join('; ')}`),
    `Order-flow check: INCOMPLETE, ${report.incomplete.length} day(s)`,
  ];
  if (report.status === 'changed') return ['Order-flow check: could not check, changed meanwhile'];
  return [`Order-flow check: unable to check: ${report.error ?? 'unknown error'}`];
}
const unable = (error: string): OrderflowCheckReport => ({ status: 'unable', total: 0, first: '', last: '', compared: 0, incomplete: [], error });
const changed = (): OrderflowCheckReport => ({ status: 'changed', total: 0, first: '', last: '', compared: 0, incomplete: [] });
function readNamedInput(root: string, name: string, day: number, hash: string): { day: OrderflowDay } | { issue: string } {
  let bytes: Buffer;
  try { bytes = readFileSync(join(root, 'days', name)); }
  catch (error) { return { issue: missing(error) ? `input ${name} missing` : `input ${name} unreadable (${errorText(error)})` }; }
  if (sha(bytes) !== hash) return { issue: `input ${name} checksum mismatch` };
  try {
    const decoded = decodeOrderDay(bytes);
    return decoded.day === day ? { day: decoded } : { issue: `input ${name} day mismatch` };
  } catch (error) { return { issue: `input ${name} unreadable (${errorText(error)})` }; }
}
/** Reuse the publisher's own selection, without its warnings; null means no readable, renderable day. */
function selectedOrderDay(root: string, day: number): OrderflowDay | null {
  const warn = console.warn; console.warn = () => {};
  try { return readOrderDay(root, day); } catch { return null; } finally { console.warn = warn; }
}
const assetFailure = (error: unknown): string => missing(error) ? 'missing' : `unreadable (${errorText(error)})`;
function checkAssets(root: string, generation: string, input: OrderflowDay, compare: boolean, issues: Set<string>): void {
  const base = join(root, SNAPSHOTS, generation);
  try {
    writeOrderflowFiles(input, (relative, bytes) => {
      const full = join(base, relative);
      if (compare) {
        let served: Buffer;
        try { served = readFileSync(full); } catch (error) { issues.add(`${relative} ${assetFailure(error)}`); return; }
        if (served.length === 0) issues.add(`${relative} empty`);
        else if (Buffer.compare(Buffer.from(bytes), served) !== 0) issues.add(`${relative} content differs`);
        return;
      }
      let fd: number | undefined;
      try { fd = openSync(full, 'r'); if (fstatSync(fd).size === 0) issues.add(`${relative} empty`); }
      catch (error) { issues.add(`${relative} ${assetFailure(error)}`); }
      finally { if (fd !== undefined) closeSync(fd); }
    });
  } catch (error) { issues.add(`cannot render exact input: ${errorText(error)}`); }
}
/**
 * Read-only order-flow archive check. Never writes, renames, deletes or takes the writer lock.
 * Verifies each published day's selected exact input and expected assets; the newest 8 published
 * days are rendered in memory, one day at a time, and compared with the served snapshot files.
 */
export function checkOrderflowArchive(root: string, options: OrderflowCheckOptions = {}): OrderflowCheckReport {
  const maxDays = options.maxDays;
  if (maxDays !== undefined && (!Number.isSafeInteger(maxDays) || maxDays < 1)) return unable('RTB_ARCHIVE_MAX_DAYS must be a positive whole number');
  const pointerPath = join(root, ARCHIVE_POINTER);
  let startRaw: string;
  try { startRaw = readFileSync(pointerPath, 'utf8'); }
  catch (error) { return unable(missing(error) ? 'archive pointer missing' : `archive pointer unreadable: ${errorText(error)}`); }
  let status: PublishedArchive;
  try {
    const parsed = readArchiveStatus(root);
    if (!parsed) return unable('archive pointer missing');
    status = parsed;
  } catch (error) { return unable(`archive pointer corrupt: ${errorText(error)}`); }
  const finish = (report: OrderflowCheckReport): OrderflowCheckReport => {
    try { return readFileSync(pointerPath, 'utf8') === startRaw ? report : changed(); } catch { return changed(); }
  };
  const pointerByDay = new Map<number, string[]>();
  for (const name of status.inputs) {
    const match = ORDER_INPUT.exec(name), date = match?.[1], day = date ? Date.parse(`${date}T00:00:00Z`) : NaN;
    if (!match || !Number.isFinite(day) || utcDay(day) !== date) return finish(unable(`archive pointer has invalid input name: ${name}`));
    const list = pointerByDay.get(day);
    if (list) list.push(name); else pointerByDay.set(day, [name]);
  }
  let candidates: number[];
  try { candidates = [...new Set([...orderDays(root), ...pointerByDay.keys()])].sort((a, b) => a - b); }
  catch (error) { return finish(unable(`cannot read exact inputs: ${errorText(error)}`)); }
  const publishedDays = [...pointerByDay.keys()].sort((a, b) => a - b), newest = new Set(publishedDays.slice(-8));
  const selectedDays = new Set<number>(), dayIssues = new Map<number, Set<string>>();
  const addIssue = (day: number, issue: string): void => {
    let list = dayIssues.get(day);
    if (!list) { list = new Set(); dayIssues.set(day, list); }
    list.add(issue);
  };
  let compared = 0;
  for (const day of candidates) {
    const names = pointerByDay.get(day), selected = selectedOrderDay(root, day);
    if (selected) selectedDays.add(day);
    if (!names) continue;
    let pointerDay: OrderflowDay | undefined;
    for (const name of names) {
      const read = readNamedInput(root, name, day, ORDER_INPUT.exec(name)![3]!);
      if ('issue' in read) addIssue(day, read.issue);
      else if (!pointerDay) pointerDay = read.day;
    }
    if (names.length > 1) addIssue(day, 'pointer names multiple inputs');
    if (!selected) addIssue(day, 'selected input missing or unreadable');
    else if (pointerDay && JSON.stringify(pointerDay) !== JSON.stringify(selected)) addIssue(day, `pointer input ${names[0]} is not the selected input`);
    const source = selected ?? pointerDay;
    if (!source) continue;
    let issues = dayIssues.get(day);
    if (!issues) { issues = new Set(); dayIssues.set(day, issues); }
    const compare = newest.has(day);
    checkAssets(root, status.generation, source, compare, issues);
    if (compare) compared++;
  }
  let maxAnchor: number | undefined;
  for (const day of [...selectedDays, ...publishedDays]) if (maxAnchor === undefined || day > maxAnchor) maxAnchor = day;
  const retained = (day: number): boolean => maxDays === undefined || maxAnchor === undefined || (maxAnchor - day) / DAY_MS < maxDays;
  for (const day of candidates) {
    if (selectedDays.has(day) && !pointerByDay.has(day) && retained(day)) addIssue(day, 'not in the generation');
    if (!selectedDays.has(day) && !pointerByDay.has(day) && retained(day)) addIssue(day, 'selected input missing or unreadable');
  }
  const incomplete: OrderflowCheckDay[] = [...dayIssues.entries()].filter(([, issues]) => issues.size > 0)
    .sort(([a], [b]) => a - b).map(([day, issues]) => ({ day: utcDay(day), issues: [...issues] }));
  const first = publishedDays.length ? utcDay(publishedDays[0]!) : '', last = publishedDays.length ? utcDay(publishedDays[publishedDays.length - 1]!) : '';
  return finish({ status: incomplete.length ? 'incomplete' : 'complete', total: publishedDays.length, first, last, compared, incomplete });
}
