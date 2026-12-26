import { el } from '../dom.ts';
import { switchRow, togglePanel, type Panel } from '../ui.ts';
import { lazy } from '../lazy.ts';
import { t } from '../i18n.ts';
import type { HealMember } from '../archive/heal-member.ts';
import { PLUS_NAME, PRO_NAME } from './name.ts';
import { PLUS_ENT, PRO_ENT, PRO_SECTIONS, horizonEnt, plusTiers } from './config.ts';
import { inMacro, knobMark, whereName, type Where } from './where.ts';
import { plus, plusEnt, type Plus, type PlusState } from './pass.ts';
import { cannotHere, keyEntry, maskKey, offlineText, onText, plusDate, type KeyEntry } from './key.ts';
import { onPatreon, patreonBox, patreonNow } from './patreon.ts';
import { tierStanding } from './tiers.ts';

export { PLUS_NAME };

/**
 * What the toolbar's Plus button opens: a browser without a key gets the presentation, one with a key (on, ended or being checked) its status.
 * Under the tiers the status is for Plus on or being checked alone: a key that opens nothing (a gift key, an account without a Plus tier, one
 * that ended) gets the presentation as a visitor does, whose foot holds Patreon's login and that key's Remove (Karl, 2026-12-07: a window about
 * a key, with Plus one more press away, was confusing).
 */
export function plusButtonAction(state: PlusState, tiers: boolean = plusTiers(), ent: number = plusEnt()): 'sheet' | 'status' {
  if (!tiers) return state === 'none' ? 'sheet' : 'status';
  const standing = tierStanding(state, ent);
  return standing === 'on' || standing === 'checking' ? 'status' : 'sheet';
}

/**
 * The status pop-up's own state: what is open in it (a key field to replace the key, the confirmation of Remove), and which key Reveal
 * was pressed for (`revealed`: a key another tab puts in its place is masked again until Reveal is pressed for it).
 */
export interface PopUi { mode: 'idle' | 'replace' | 'confirm'; revealed: string | null; removed: boolean }
export type PopAction = 'replace' | 'remove' | 'remove-yes' | 'remove-no' | 'cancel' | 'retry' | 'save';
/** What the pop-up shows for a membership and its own state. */
export interface PopView {
  /** The first line: its tone (a check, a spinner, a warning, plain) and words; null for none. */
  status: { tone: 'ok' | 'checking' | 'error' | 'plain'; text: string } | null;
  /** The key as shown (masked until Reveal is pressed for it) with Reveal and Copy beside it, while Plus is on; else null. */
  key: string | null;
  /** The buttons under it, in order. */
  actions: PopAction[];
  /** The confirmation's words while Remove waits for its answer. */
  confirm: string | null;
  /** A key field: an ended membership's, Replace key's, or one for a browser whose key was just removed. */
  entry: boolean;
  /** Lines under the status: a membership this tab could not store, and when storing it failed for another reason than a full storage. */
  notes: string[];
  /**
   * Under the tiers: Patreon's login stands where the key was (patreon.ts `patreonBox`: where the membership stands, what the last login came
   * to, "Log in with Patreon"); no key is shown, replaced or typed. Absent off the tiers.
   */
  patreon?: boolean;
}

/**
 * The pop-up for where the membership stands. On: until when, the key (masked; Reveal, Copy), Replace key, Remove from this browser (which
 * asks first: it does not cancel a subscription). Ended: when, that everything free stays, and a key field. Being checked: the check, or
 * once a renewal could not reach the server, that Plus could not be verified, with Try again (never "ended": only the server's refusal
 * ends a membership). None: the key was just removed here.
 */
export function popView(m: { state: PlusState; until: number | null; key: string | null; unverified: boolean; unstored?: boolean; saveFailed?: boolean; ent?: number }, ui: PopUi, tiers = false): PopView {
  if (tiers) return tierPopView(m, ui);
  // A membership this tab took but could not store (the checkout recovery, 2026-11-20): it lasts until the tab closes; Try again stores it.
  const removedHere = m.state === 'none' && m.unstored === true;
  const notes = m.unstored && m.state !== 'none' ? [t('This browser would not keep Plus: it lasts until this tab closes. Copy the key now and enter it again next time.'), ...(m.saveFailed ? [t('Plus could not be saved in this browser just now.')] : [])]
    : removedHere && m.saveFailed ? [t('Plus could not be saved in this browser just now.')] : [];
  const save: PopAction[] = m.unstored && m.saveFailed && ui.mode === 'idle' ? ['save'] : [];
  if (m.state === 'on') {
    const actions: PopAction[] = ui.mode === 'confirm' ? ['remove-yes', 'remove-no'] : ui.mode === 'replace' ? ['cancel'] : [...save, 'replace', 'remove'];
    return { status: { tone: 'ok', text: onText(m.until) }, key: m.key ? (ui.revealed !== null && ui.revealed === m.key ? m.key : maskKey(m.key)) : null, actions,
      confirm: ui.mode === 'confirm' ? t('Remove your key from this browser? This doesn\'t cancel a subscription.') : null, entry: ui.mode === 'replace', notes };
  }
  if (m.state === 'ended') {
    return { status: { tone: 'plain', text: m.until ? t('Plus ended on {date}. Everything free stays.', { date: plusDate(m.until) }) : t('Plus has ended in this browser. Everything free stays.') }, key: null, actions: save, confirm: null, entry: true, notes };
  }
  if (m.state === 'checking') {
    return m.unverified ? { status: { tone: 'error', text: offlineText() }, key: null, actions: [...save, 'retry'], confirm: null, entry: false, notes }
      : { status: { tone: 'checking', text: t('Checking Plus with the server…') }, key: null, actions: save, confirm: null, entry: false, notes };
  }
  // A Remove this browser did not store: removed in this tab only, with Try again (Sol, code review C2-6).
  if (removedHere) return { status: { tone: 'error', text: t('Removed in this tab only: this browser still keeps the key.') }, key: null, actions: save, confirm: null, entry: false, notes };
  return { status: ui.removed ? { tone: 'ok', text: t('Key removed from this browser.') } : null, key: null, actions: [], confirm: null, entry: !ui.removed, notes };
}

/**
 * The pop-up under the tiers: Patreon's login says where the membership stands (a key whose pass is below Plus's level reads as no Plus) and
 * offers the login; under it Remove from this browser while Plus is on (asked first: the Patreon membership is not touched), Try again while
 * Plus could not be verified, and Try again for a membership this tab could not store. No key is shown, replaced or typed. A Remove this tab
 * could not store says so, with the login beside it (Sol r2, P3-5: the tab holds no Plus then). A key whose pass is below Plus's level (a
 * Patreon account without a Plus tier, a gift key) can be removed like any other, nothing changing on Patreon.
 */
function tierPopView(m: { state: PlusState; until: number | null; unverified: boolean; unstored?: boolean; saveFailed?: boolean; ent?: number }, ui: PopUi): PopView {
  const standing = tierStanding(m.state, m.ent ?? 0), notes = m.unstored && m.saveFailed ? [t('Plus could not be saved in this browser just now.')] : [];
  const save: PopAction[] = m.unstored && m.saveFailed && ui.mode === 'idle' ? ['save'] : [];
  if (m.state === 'none' && m.unstored === true) return { status: { tone: 'error', text: t('Removed in this tab only: this browser still keeps the key.') }, key: null, actions: save, confirm: null, entry: false, notes, patreon: true };
  if (m.state === 'none') return { status: null, key: null, actions: save, confirm: null, entry: false, notes, patreon: true };
  // A key is stored: Remove whatever its pass says (on, below Plus's level, being checked, ended: Sol r3, P2-1), asked first.
  const ask = standing === 'on' ? t('Remove Plus from this browser? Your Patreon membership stays as it is.') : t('Remove this key from this browser? Nothing changes on Patreon.');
  const retry: PopAction[] = standing === 'checking' && m.unverified ? ['retry'] : [];
  return { status: null, key: null, actions: ui.mode === 'confirm' ? ['remove-yes', 'remove-no'] : [...save, ...retry, 'remove'], confirm: ui.mode === 'confirm' ? ask : null, entry: false, notes, patreon: true };
}

/**
 * What a press does to the pop-up's state, and to the membership (`forget`: the key leaves this browser; `retry`: ask the server again now;
 * `save`: store a membership this tab could not store). Reveal is pressed for `key`, the key shown: pressed again (or for another key) it masks.
 */
export function popPress(ui: PopUi, action: PopAction | 'reveal', key: string | null = null): { ui: PopUi; effect: 'forget' | 'retry' | 'save' | null } {
  switch (action) {
    case 'reveal': return { ui: { ...ui, revealed: ui.revealed !== null && ui.revealed === key ? null : key }, effect: null };
    case 'replace': return { ui: { ...ui, mode: 'replace' }, effect: null };
    case 'remove': return { ui: { ...ui, mode: 'confirm' }, effect: null };
    case 'remove-no': case 'cancel': return { ui: { ...ui, mode: 'idle' }, effect: null };
    case 'remove-yes': return { ui: { mode: 'idle', revealed: null, removed: true }, effect: 'forget' };
    case 'retry': return { ui, effect: 'retry' };
    case 'save': return { ui, effect: 'save' };
  }
}

/**
 * Copy the key: to the clipboard where the browser allows it (`copied`), else the pop-up shows the key selected in its field for the person
 * to copy (`select`), as a browser without clipboard access, or one that refuses it, leaves no other way.
 */
export async function copyKey(key: string, clipboard: Pick<Clipboard, 'writeText'> | undefined = typeof navigator === 'undefined' ? undefined : navigator.clipboard): Promise<'copied' | 'select'> {
  if (!clipboard || typeof clipboard.writeText !== 'function') return 'select';
  try { await clipboard.writeText(key); return 'copied'; } catch { return 'select'; }
}

/**
 * Show what Plus adds: the presentation sheet (plus/sheet-entry.ts: the sheet, its styles and the demo), fetched soon after the page's start (main.ts) or the first time it opens, never with the page; the
 * focus goes back to `opener` when it closes. A file that cannot be fetched (a deploy since the tab opened) is said by `lazy`.
 */
export function seePlus(opener: HTMLElement, at?: string): void {
  // While its files come, the phone bar's key runs its light (mobile.css): a press on a slow connection is never answered by nothing.
  opener.dataset.opening = '';
  void lazy(() => import('./sheet-entry.ts')).then(sheet => { delete opener.dataset.opening; sheet?.openSheet(opener, undefined, at); });
}

const LABELS: Record<PopAction, () => string> = {
  replace: () => t('Replace key'), remove: () => t('Remove from this browser'), 'remove-yes': () => t('Remove'), 'remove-no': () => t('Keep'), cancel: () => t('Cancel'), retry: () => t('Try again'),
  save: () => t('Try again'),
};

/**
 * A phone's way into what Plus opened (Karl, 2026-12-08: the lines named features and led nowhere): what each line of the member's pop-up does
 * there, given by the page (doors.ts). Absent (a computer, the Plus page), the lines are words. A feature a phone does not have (PnL positions)
 * has no line on one.
 */
export interface PlusDoors { groups(): void; history(): void; trades(): void; compass(): void; horizon(): void; skiron(): void; argus(): void; data(): void }
let doors: () => PlusDoors | null = () => null;
export const setPlusDoors = (get: () => PlusDoors | null): void => { doors = get; };

/** Local-server SQLite self-healing controller (`archive/heal-member.ts`), installed only when the page runs locally for BTC. */
let plusHeal: () => HealMember | null = () => null;
export const setPlusHeal = (get: () => HealMember | null): void => { plusHeal = get; };

function healStatusText(heal: HealMember): string {
  if (!heal.allowed) return t('Off in this browser.');
  if (heal.older) return t('Your recorder is too old for this. Update it and start it again: Run locally has the steps.');
  if (heal.failed) return t('No answer from the recorder yet.');
  const s = heal.state;
  if (s.state === 'verifying' || s.state === 'running') {
    return s.minutes > 0 ? t('Filled {n} minutes so far…', { n: s.minutes }) : t('Checking and filling local gaps…');
  }
  if (s.state === 'refused') return t('The data server did not accept the membership.');
  if (s.state === 'error') {
    return s.error === 'local database write failed'
      ? t('Local database write failed; will try again.')
      : t('Could not reach the history server; will try again.');
  }
  if (s.state === 'done') {
    return s.minutes > 0
      ? t('Filled {n} missing minutes ({hours} h) in the local database.', { n: s.minutes, hours: s.hours })
      : t('Local database has no fillable gaps in the last 48 h.');
  }
  return t('Waiting for recorder…');
}

const SVGNS = 'http://www.w3.org/2000/svg';
let miniHealSeq = 0;

function sv<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

function svAdd<K extends keyof SVGElementTagNameMap>(parent: Element, tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const node = sv(tag, attrs);
  parent.append(node);
  return node;
}

function svText(parent: Element, words: string, attrs: Record<string, string | number> = {}): SVGTextElement {
  const node = svAdd(parent, 'text', attrs);
  node.textContent = words;
  return node;
}

function healTone(heal: HealMember): 'off' | 'err' | 'run' | 'ok' | 'wait' {
  if (!heal.allowed || heal.older) return 'off';
  if (heal.failed || heal.state.state === 'error' || heal.state.state === 'refused') return 'err';
  if (heal.state.state === 'verifying' || heal.state.state === 'running') return 'run';
  if (heal.state.state === 'done') return 'ok';
  return 'wait';
}

/**
 * Compact dual-wipe animated SVG inside the Plus dropdown's self-healing card: left and right live recording around a
 * center downtime gap ("PC off" + flatlined CVD + hollow Local DB blocks) that sweeps seamlessly into recovered heatmap
 * walls, candles, orders, continuous Spot/Perp CVD, and filled local DB blocks while enabled.
 */
function healMiniVisual(on: boolean, busy: boolean): SVGSVGElement {
  const uid = `pphl${++miniHealSeq}`;
  const x0 = 4, x1 = 292, W = x1 - x0, gx0 = 100, gx1 = 196, gw = gx1 - gx0;
  const hmY = 4, hmH = 44, cvdY = 51, cvdH = 25, dbY = 80, dbH = 11;
  const f1 = (v: number): string => v.toFixed(1);
  const s = sv('svg', {
    viewBox: '0 0 296 95',
    class: `pp-heal-vis ${on ? 'on' : 'off'}${on && busy ? ' busy' : ''}`,
    role: 'img',
    'aria-label': t('Self-healing local history: fills downtime gaps in heatmap, CVD and local database'),
  });

  const defs = svAdd(s, 'defs');
  const pat = svAdd(defs, 'pattern', { id: `${uid}-ht`, width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' });
  svAdd(pat, 'line', { x1: 0, y1: 0, x2: 0, y2: 6, class: 'pp-hl-hatch' });

  const grad = svAdd(defs, 'linearGradient', { id: `${uid}-bm`, x1: '0%', y1: '0%', x2: '100%', y2: '0%' });
  svAdd(grad, 'stop', { offset: '0%', class: 'pp-hl-s0' });
  svAdd(grad, 'stop', { offset: '78%', class: 'pp-hl-s1' });
  svAdd(grad, 'stop', { offset: '100%', class: 'pp-hl-s2' });

  const clipIn = svAdd(defs, 'clipPath', { id: `${uid}-in` });
  svAdd(clipIn, 'rect', { x: gx0 - gw, y: 0, width: gw, height: 95, class: 'pp-hl-sweep' });
  const clipOut = svAdd(defs, 'clipPath', { id: `${uid}-out` });
  svAdd(clipOut, 'rect', { x: gx0, y: 0, width: gw, height: 95, class: 'pp-hl-sweep' });
  const clipGap = svAdd(defs, 'clipPath', { id: `${uid}-gap` });
  svAdd(clipGap, 'rect', { x: gx0, y: 0, width: gw, height: 95 });

  // Panel frames & subtle gridlines
  svAdd(s, 'rect', { x: x0 + 0.5, y: hmY + 0.5, width: W - 1, height: hmH - 1, rx: 2, class: 'pp-hl-frame' });
  svAdd(s, 'line', { x1: x0 + 1, x2: x1 - 1, y1: hmY + 22.5, y2: hmY + 22.5, class: 'pp-hl-grid' });
  svAdd(s, 'rect', { x: x0 + 0.5, y: cvdY + 0.5, width: W - 1, height: cvdH - 1, rx: 2, class: 'pp-hl-frame' });
  svAdd(s, 'line', { x1: x0 + 1, x2: x1 - 1, y1: cvdY + 12.5, y2: cvdY + 12.5, class: 'pp-hl-grid' });

  // Heatmap walls across left, gap, right
  const walls: { y: number; h: number; a: number; b: number; side: 'b' | 'a'; str: 'hi' | 'md' }[] = [
    { y: hmY + 5, h: 3, a: 6, b: 236, side: 'a', str: 'hi' },
    { y: hmY + 12, h: 2.4, a: 24, b: 224, side: 'a', str: 'md' },
    { y: hmY + 31, h: 2.4, a: 12, b: 286, side: 'b', str: 'md' },
    { y: hmY + 37, h: 3, a: 6, b: 290, side: 'b', str: 'hi' },
  ];
  const drawWalls = (parent: Element, lo: number, hi: number): void => {
    for (const w of walls) {
      const a = Math.max(w.a, lo), b = Math.min(w.b, hi);
      if (b <= a) continue;
      svAdd(parent, 'rect', { x: f1(a), y: f1(w.y), width: f1(b - a), height: f1(w.h), rx: 0.8, class: `pp-hl-wall pp-${w.side} pp-hl-${w.str}` });
    }
  };

  // 15 candles: 5 left, 5 inside gap, 5 right (right stays cleanly below top-right 48 h pill)
  const cPath = [30, 27, 29, 24, 26, 23, 25, 29, 32, 28, 24, 25, 28, 25, 27, 24];
  const candles = Array.from({ length: 15 }, (_, i) => {
    const cx = x0 + 10 + i * ((W - 20) / 14);
    const o = hmY + cPath[i]!, c = hmY + cPath[i + 1]!;
    const hi = Math.min(o, c) - 2.5 - (i % 3), lo = Math.max(o, c) + 2.5 + ((i + 1) % 3);
    return { cx, o, c, hi, lo, up: c <= o, inGap: cx >= gx0 && cx <= gx1 };
  });
  const drawCandle = (parent: Element, cd: (typeof candles)[number]): void => {
    const cls = cd.up ? 'pp-b' : 'pp-a';
    svAdd(parent, 'line', { x1: f1(cd.cx), x2: f1(cd.cx), y1: f1(cd.hi), y2: f1(cd.lo), class: `pp-hl-wick ${cls}` });
    svAdd(parent, 'rect', { x: f1(cd.cx - 2.7), y: f1(Math.min(cd.o, cd.c)), width: 5.4, height: f1(Math.max(2, Math.abs(cd.c - cd.o))), rx: 0.6, class: `pp-hl-body ${cls}` });
  };

  // Recorded left & right heatmap segments
  const staticHm = svAdd(s, 'g');
  drawWalls(staticHm, x0 + 1, gx0);
  drawWalls(staticHm, gx1, x1 - 1);
  for (const cd of candles) if (!cd.inGap) drawCandle(staticHm, cd);
  svAdd(staticHm, 'circle', { cx: 48, cy: hmY + 23, r: 3.4, class: 'pp-hl-dot pp-b' });
  svAdd(staticHm, 'circle', { cx: 244, cy: hmY + 24, r: 3.6, class: 'pp-hl-dot pp-b' });

  // Spot & Perp CVD curves
  const spotPts: [number, number][] = [
    [6, 61], [24, 58], [44, 60], [64, 56], [84, 60], [100, 63],
    [116, 67], [134, 69], [150, 64], [168, 60], [184, 56], [196, 58],
    [216, 55], [238, 57], [262, 54], [290, 53],
  ];
  const perpPts: [number, number][] = [
    [6, 68], [24, 66], [44, 69], [64, 65], [84, 68], [100, 70],
    [116, 72], [134, 69], [150, 72], [168, 67], [184, 63], [196, 65],
    [216, 63], [238, 65], [262, 61], [290, 60],
  ];
  const poly = (pts: readonly [number, number][]): string => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${f1(x)},${f1(y)}`).join('');
  const leftSpot = spotPts.slice(0, 6), midSpot = spotPts.slice(5, 12), rightSpot = spotPts.slice(11);
  const leftPerp = perpPts.slice(0, 6), midPerp = perpPts.slice(5, 12), rightPerp = perpPts.slice(11);

  const staticCvd = svAdd(s, 'g');
  svAdd(staticCvd, 'path', { d: poly(leftSpot), class: 'pp-hl-spot' });
  svAdd(staticCvd, 'path', { d: poly(rightSpot), class: 'pp-hl-spot' });
  svAdd(staticCvd, 'path', { d: poly(leftPerp), class: 'pp-hl-perp' });
  svAdd(staticCvd, 'path', { d: poly(rightPerp), class: 'pp-hl-perp' });

  // Local DB 9-block bar (blocks 3..5 align pixel-for-pixel with [gx0, gx1])
  const slotW = W / 9;
  const staticDb = svAdd(s, 'g');
  for (let i = 0; i < 9; i++) {
    const bx = x0 + i * slotW + 1.5, bw = slotW - 3;
    svAdd(staticDb, 'rect', { x: f1(bx), y: dbY, width: f1(bw), height: dbH, rx: 2, class: i >= 3 && i <= 5 ? 'pp-hl-db-hole' : 'pp-hl-db-live' });
  }

  // Unhealed downtime layer inside gap
  const gapOuter = svAdd(s, 'g', { 'clip-path': `url(#${uid}-gap)` });
  const unhealed = svAdd(gapOuter, 'g', { 'clip-path': `url(#${uid}-out)` });
  svAdd(unhealed, 'rect', { x: gx0, y: hmY + 1, width: gw, height: hmH - 2, class: 'pp-hl-void' });
  svAdd(unhealed, 'rect', { x: gx0, y: hmY + 1, width: gw, height: hmH - 2, fill: `url(#${uid}-ht)` });
  svAdd(unhealed, 'rect', { x: gx0, y: cvdY + 1, width: gw, height: cvdH - 2, class: 'pp-hl-void' });
  svAdd(unhealed, 'rect', { x: gx0, y: cvdY + 1, width: gw, height: cvdH - 2, fill: `url(#${uid}-ht)` });
  const sL = leftSpot.at(-1)![1], sR = rightSpot[0]![1];
  const pL = leftPerp.at(-1)![1], pR = rightPerp[0]![1];
  svAdd(unhealed, 'path', { d: `M${gx0},${sL}H${gx1}V${sR}`, class: 'pp-hl-flat pp-hl-spot' });
  svAdd(unhealed, 'path', { d: `M${gx0},${pL}H${gx1}V${pR}`, class: 'pp-hl-flat pp-hl-perp' });
  const pcOff = svAdd(gapOuter, 'g', { class: 'pp-hl-off' });
  const pcX = gx0 + gw / 2;
  svAdd(pcOff, 'rect', { x: f1(pcX - 38), y: hmY + 13, width: 76, height: 18, rx: 9, class: 'pp-hl-off-bg' });
  svAdd(pcOff, 'path', { d: `M${f1(pcX - 28)},${hmY + 19.6} a3.2,3.2 0 1 0 3.8,0 M${f1(pcX - 26.1)},${hmY + 18.2} v3.4`, class: 'pp-hl-off-ic' });
  svText(pcOff, t('PC off'), { x: f1(pcX + 5), y: hmY + 25.2, 'text-anchor': 'middle', class: 'pp-hl-off-tx' });

  // Healed recovery layer inside gap
  const healed = svAdd(gapOuter, 'g', { 'clip-path': `url(#${uid}-in)` });
  svAdd(healed, 'rect', { x: gx0, y: hmY + 1, width: gw, height: hmH - 2, class: 'pp-hl-tint' });
  svAdd(healed, 'rect', { x: gx0, y: cvdY + 1, width: gw, height: cvdH - 2, class: 'pp-hl-tint' });
  drawWalls(healed, gx0, gx1);
  for (const cd of candles) if (cd.inGap) drawCandle(healed, cd);
  svAdd(healed, 'circle', { cx: 132, cy: hmY + 31, r: 4.4, class: 'pp-hl-dot pp-a' });
  svAdd(healed, 'circle', { cx: 174, cy: hmY + 21, r: 4.8, class: 'pp-hl-dot pp-b' });
  svAdd(healed, 'path', { d: `M145,${hmY + 35 - 3.3} l3.3,3.3 l-3.3,3.3 l-3.3,-3.3 Z`, class: 'pp-hl-liq pp-a' });
  svAdd(healed, 'path', { d: poly(midSpot), class: 'pp-hl-spot' });
  svAdd(healed, 'path', { d: poly(midPerp), class: 'pp-hl-perp' });
  for (let i = 3; i <= 5; i++) {
    const bx = x0 + i * slotW + 1.5, bw = slotW - 3;
    svAdd(healed, 'rect', { x: f1(bx), y: dbY, width: f1(bw), height: dbH, rx: 2, class: 'pp-hl-db-healed' });
  }
  svAdd(healed, 'line', { x1: gx0 + 0.5, x2: gx0 + 0.5, y1: hmY + 1, y2: dbY + dbH, class: 'pp-hl-edge' });
  svAdd(healed, 'line', { x1: gx1 - 0.5, x2: gx1 - 0.5, y1: hmY + 1, y2: dbY + dbH, class: 'pp-hl-edge' });

  // Top-right 48 h completion pill (sits cleanly above right-side candles)
  const pill = svAdd(s, 'g', { class: 'pp-hl-done' });
  svAdd(pill, 'rect', { x: x1 - 47, y: hmY + 3.5, width: 43, height: 13.5, rx: 6.75, class: 'pp-hl-pill-bg' });
  svAdd(pill, 'path', { d: `M${x1 - 41.5},${hmY + 10.4} l1.8,1.8 l3.5,-3.8`, class: 'pp-hl-pill-ck' });
  svText(pill, '48 h', { x: x1 - 21.5, y: hmY + 13.2, 'text-anchor': 'middle', class: 'pp-hl-pill-tx' });

  // Luminous Plus scan beam
  const beam = svAdd(s, 'g', { class: 'pp-hl-beam' });
  svAdd(beam, 'rect', { x: gx0 - 20, y: hmY + 1, width: 20, height: dbY + dbH - hmY - 1, fill: `url(#${uid}-bm)` });
  svAdd(beam, 'line', { x1: gx0, x2: gx0, y1: hmY + 1, y2: dbY + dbH, class: 'pp-hl-beam-ln' });
  svAdd(beam, 'path', { d: `M${gx0 - 2.6},${cvdY + cvdH + 1.2} l2.6,2.2 l2.6,-2.2`, class: 'pp-hl-pill-ck' });
  svAdd(beam, 'circle', { cx: gx0, cy: dbY + dbH / 2, r: 2.7, class: 'pp-hl-beam-dot' });

  return s;
}

/**
 * What the plan has opened in this browser, a line each under the line that says it is on, by the view it is found in and that of the view on the screen
 * first; on a phone a button each (`PlusDoors`), where Argus's anomalies and its warnings share a door: they are in one panel.
 */
const havingList = (close: () => void, open: PlusDoors | null, ent: number): HTMLElement => {
  const horizon = ent >= horizonEnt(), pro = ent >= PRO_ENT, first = <T>(on: boolean, ...rows: T[]): T[] => on ? rows : [];
  const line = (name: string): HTMLElement => el('li', { textContent: name });
  const door = (id: string, name: string, go: () => void): HTMLElement => {
    const b = el('button', { type: 'button', class: 'pp-door', onclick: () => { close(); go(); } }, el('span', { textContent: name }), el('span', { class: 'pp-arrow', ariaHidden: 'true', textContent: '→' }));
    b.dataset.focus = id;
    return el('li', {}, b);
  };
  const rows: Record<Where, HTMLElement[]> = open ? {
    live: [...first(pro, door('door-skiron', 'Skiron', open.skiron)), door('door-groups', t('Trader groups side by side'), open.groups), door('door-history', t('The whole history'), open.history), door('door-trades', t('Trade history on the chart'), open.trades)],
    both: first(pro, door('door-argus', 'Argus', open.argus), door('door-data', t('Recorded data to download'), open.data)),
    macro: [door('door-compass', t('Compass signals on your phone'), open.compass), ...first(horizon, door('door-horizon', t('Horizon'), open.horizon))],
  } : {
    live: [...first(pro, 'Skiron'), t('Trader groups side by side'), t('The whole history'), t('PnL positions'), t('Trade history on the chart'), t('Self-healing local history')].map(line),
    both: first(pro, t('Argus anomalies'), t('Argus warnings'), t('Recorded data to download')).map(line),
    macro: [t('Compass signals on your phone'), ...first(horizon, t('Horizon'))].map(line),
  };
  const group = (where: Where): HTMLElement[] => {
    if (!rows[where].length) return []; const mark = el('span', { class: 'pp-in-mark', ariaHidden: 'true' }); mark.innerHTML = knobMark(where);
    const list = el('ul', { class: open ? 'pp-rows pp-doors' : 'pp-rows', ariaLabel: whereName(where) }, ...rows[where]); return [el('p', { class: 'pp-in' }, mark, el('span', { textContent: whereName(where) })), list];
  };
  return el('div', { class: 'pp-list' }, ...(inMacro() ? ['macro', 'both', 'live'] as const : ['live', 'both', 'macro'] as const).flatMap(group));
};

/** What the status pop-up works with: the membership, how it is drawn again and closed, what See what Plus adds opens, the clipboard, the key form. */
export interface PopDeps {
  /** The membership; with a database also whether this tab takes keys, holds one it could not store, and Try again for it. */
  member: Pick<Plus, 'state' | 'until' | 'key' | 'unverified' | 'forget' | 'retry' | 'subscribe'> & Partial<Pick<Plus, 'takesKeys' | 'unstored' | 'saveFailed' | 'keepAgain' | 'mode' | 'why' | 'pass' | 'unverifiedWhy' | 'waitUntil'>>;
  /** Under the tiers: Patreon's login in place of the key (`popView`'s `patreon`), and the level of the pass in force (`plusEnt`). */
  tiers?: boolean;
  ent?: () => number;
  /** Draw the pop-up again (the panel's `render`, which gives the keyboard back to the control with the same `data-focus`). */
  redraw(): void;
  close(): void;
  /** `at`: the section it opens at, for what Pro adds. */
  see(at?: string): void;
  /** On a phone, what each line of what Plus opened does (`PlusDoors`). */
  doors?: () => PlusDoors | null;
  /** Local-server SQLite self-healing controller when running locally for BTC. */
  heal?: () => HealMember | null;
  copy?: (key: string) => Promise<'copied' | 'select'>;
  entry?: (o: { onSuccess: () => void; blocked?: () => boolean }) => KeyEntry;
}
export interface StatusPop {
  /** Draw it into `body` (the panel's, emptied by the panel). */
  build(body: HTMLElement): void;
  /** Give the keyboard its first control (the pop-up just opened). */
  focusFirst(body: HTMLElement): void;
  /** It closed: its listener, a pending copy and a key being checked are given up. */
  destroy(): void;
}

/**
 * The status pop-up's contents and behaviour, apart from the panel it is shown in. It keeps one key form while it is shown, through every
 * redraw (what is typed in it and a key being checked stay); Reveal holds for the key it was pressed for; a clipboard answer that comes after
 * Hide, another key or the pop-up's closing is dropped; a press that moves the keyboard says where.
 */
export function createStatusPop(deps: PopDeps): StatusPop {
  const member = deps.member, copy = deps.copy ?? (key => copyKey(key));
  let ui: PopUi = { mode: 'idle', revealed: null, removed: false };
  let hint = '', hintFor: string | null = null, copiedUntil = 0, copies = 0, focusNext: string | null = null, gone = false, waitTimer = 0;
  let lastKey = member.key, entry: { kind: 'replace' | 'ended' | 'none'; form: KeyEntry } | null = null;
  const timers = new Set<number>();
  const later = (ms: number, run: () => void): void => { const id = window.setTimeout(() => { timers.delete(id); if (!gone) run(); }, ms); timers.add(id); };
  const dropEntry = (): void => { entry?.form.destroy(); entry = null; };
  const redraw = (): void => { if (!gone) deps.redraw(); };
  const off = member.subscribe(redraw);
  // Under the tiers what a Patreon login came to is said in the pop-up as it comes (never by opening anything).
  const offPatreon = deps.tiers ? onPatreon(redraw) : () => {};
  const healInstance = deps.heal?.() ?? null;
  const offHeal = healInstance ? healInstance.onChange(redraw) : () => {};
  const press = (action: PopAction | 'reveal'): void => {
    // A tab that takes no key removes none either (its database not open while the browser's membership lives there): it says so.
    if (action === 'remove-yes' && member.takesKeys === false) { ui = { ...ui, mode: 'idle' }; hint = cannotHere(); hintFor = member.key; focusNext = 'remove'; redraw(); return; }
    const next = popPress(ui, action, member.key);
    // Hide, or anything that changes what is shown, makes a copy still under way say nothing when it ends.
    if (action === 'reveal' && next.ui.revealed === null) { copies++; hint = ''; }
    ui = next.ui;
    if (action !== 'reveal') hint = '';
    focusNext = action === 'remove' ? 'remove-no' : action === 'remove-no' ? 'remove' : action === 'cancel' ? 'replace' : action === 'remove-yes' ? 'see' : action === 'replace' ? 'key-in' : null;
    if (action === 'cancel') dropEntry();
    if (next.effect === 'forget') void member.forget();
    else if (next.effect === 'retry') member.retry();
    else if (next.effect === 'save') void member.keepAgain?.();
    redraw();
  };
  const build = (body: HTMLElement): void => {
    // Another key came in (another tab, a key replaced here): what was revealed, said or asked about the old one goes.
    if (member.key !== lastKey) {
      // The key entered in Replace key, or another tab's: said, and the keyboard goes to Replace key (its field is gone).
      const replaced = ui.mode === 'replace' && member.state === 'on';
      lastKey = member.key; copies++; hint = ''; hintFor = null; copiedUntil = 0;
      if (ui.mode !== 'idle') ui = { ...ui, mode: 'idle' };
      if (entry?.kind === 'replace') dropEntry();
      if (replaced) { hint = t('Key replaced.'); hintFor = member.key; focusNext = 'replace'; }
    }
    const view = popView({ state: member.state, until: member.until, key: member.key, unverified: member.unverified, unstored: member.unstored === true, saveFailed: member.saveFailed === true,
      ...(deps.tiers ? { ent: deps.ent?.() ?? 0 } : {}) }, ui, deps.tiers === true);
    const parts: HTMLElement[] = [];
    if (view.status) {
      const mark = view.status.tone === 'checking' ? el('span', { class: 'spin', ariaHidden: 'true' }) : view.status.tone === 'plain' ? null : el('span', { class: 'pp-mark', ariaHidden: 'true' });
      parts.push(el('p', { class: `pp-status ${view.status.tone}`, role: 'status' }, ...(mark ? [mark] : []), el('span', { textContent: view.status.text })));
    }
    for (const note of view.notes) parts.push(el('p', { class: 'pp-note', textContent: note }));
    // A hint about the key that is not about a copy (a Remove this tab cannot do) is said under the status.
    if (hint && hintFor === member.key && view.key === null) parts.push(el('p', { class: 'pp-hint', role: 'status', textContent: hint }));
    if (view.key !== null) {
      const shown = ui.revealed !== null && ui.revealed === member.key;
      const box = el('input', { type: 'text', class: 'pp-key', readOnly: true, value: view.key, ariaLabel: shown ? t('Your key') : t('Your key, hidden') });
      box.dataset.focus = 'key';
      const reveal = el('button', { type: 'button', class: 'pp-small', textContent: shown ? t('Hide') : t('Reveal'), onclick: () => press('reveal') });
      reveal.dataset.focus = 'reveal'; reveal.setAttribute('aria-pressed', String(shown));
      const copyButton = el('button', { type: 'button', class: 'pp-small', textContent: Date.now() < copiedUntil ? t('Copied') : t('Copy') });
      copyButton.dataset.focus = 'copy';
      copyButton.onclick = () => {
        const key = member.key ?? '', ticket = ++copies;
        void copy(key).then(result => {
          // Given up meanwhile: Hide, another key, the pop-up closed.
          if (gone || ticket !== copies || member.key !== key) return;
          if (result === 'copied') { copiedUntil = Date.now() + 1_600; later(1_650, redraw); redraw(); return; }
          // No clipboard here: the key shown and selected in its field, for the person to copy.
          ui = { ...ui, revealed: key }; hint = t('Key selected. Copy it now.'); hintFor = key; focusNext = 'key'; redraw();
        });
      };
      parts.push(el('div', { class: 'pp-keybox' }, el('p', { class: 'pp-label', textContent: t('Your key') }), el('div', { class: 'pp-keyrow' }, box, reveal, copyButton),
        el('p', { class: 'pp-hint', role: 'status', textContent: hintFor === member.key ? hint : '' })));
    }
    // Try again stays off until the wait the Worker named while Patreon could not be checked (Sol r3, P3-1); the pop-up is drawn again then.
    const waiting = member.waitUntil ?? null;
    window.clearTimeout(waitTimer); waitTimer = 0;
    if (waiting !== null) waitTimer = window.setTimeout(() => { waitTimer = 0; if (!gone) redraw(); }, Math.max(0, waiting - Date.now()) + 50);
    // Under the tiers, what a member has (the sections of See what Plus adds), See what Plus adds, and only then Remove, set apart and quiet:
    // the first thing in a member's own pop-up is not the way out of it (2026-12-07).
    const tail: HTMLElement[] = [], has = deps.tiers === true && member.state === 'on' && (deps.ent?.() ?? 0) >= PLUS_ENT;
    const buttons = (list: PopAction[]): HTMLElement[] => list.map(action => {
      const b = el('button', { type: 'button', class: `pp-small${action === 'remove-yes' ? ' danger' : ''}`, textContent: LABELS[action](), disabled: action === 'retry' && waiting !== null, onclick: () => press(action) });
      b.dataset.focus = action;
      return b;
    });
    // One key form while it is wanted, kept through every redraw: its field, its answer and a key being checked stay.
    const want = view.entry ? (member.state === 'on' ? 'replace' : member.state === 'ended' ? 'ended' : 'none') : null;
    if (entry && entry.kind !== want) dropEntry();
    if (want && !entry) {
      const form = (deps.entry ?? (o => keyEntry(o)))({ onSuccess: () => { if (want === 'replace') { ui = { ...ui, mode: 'idle', revealed: null }; hint = t('Key replaced.'); hintFor = member.key; focusNext = 'replace'; dropEntry(); redraw(); } },
        // While this tab's database opens the form is disabled with no word, as on the Plus page.
        blocked: () => member.mode === 'opening' });
      entry = { kind: want, form };
    }
    entry?.form.refresh?.();
    // Under the tiers Patreon's login stands where the key form stood, Remove's question included (where Plus stands stays said while it asks;
    // its button keeps the keyboard through a redraw: `data-focus`).
    if (view.patreon) parts.push(patreonBox(patreonNow({ state: member.state, unverified: member.unverified, why: member.why ?? '', unstored: member.unstored, unverifiedWhy: member.unverifiedWhy, pass: () => member.pass?.() ?? null })));
    if (view.confirm) {
      const id = 'pp-confirm-text';
      if (has) parts.push(havingList(deps.close, deps.doors?.() ?? null, deps.ent?.() ?? 0));
      const box = el('div', { class: 'pp-confirm', role: 'group' }, el('p', { id, textContent: view.confirm }), el('div', { class: 'pp-actions' }, ...buttons(view.actions)));
      box.setAttribute('aria-labelledby', id);
      (has ? tail : parts).push(box);
    } else if (entry?.kind === 'replace') {
      parts.push(el('div', { class: 'pp-replace' }, entry.form.root, el('div', { class: 'pp-actions' }, ...buttons(view.actions))));
    } else {
      if (entry) parts.push(entry.form.root);
      if (has) {
        parts.push(havingList(deps.close, deps.doors?.() ?? null, deps.ent?.() ?? 0));
        if (healInstance) {
          const tone = healTone(healInstance);
          parts.push(el('div', { class: `pp-heal pp-heal-${tone}` },
            switchRow(
              t('Self-healing local history'),
              t('Backfills missing BTC minutes into your local database (last 48 h). Local HTTP and AI tools read the filled history.'),
              healInstance.allowed,
              on => { void healInstance.set(on); },
            ),
            healMiniVisual(healInstance.allowed && !healInstance.older, tone === 'run'),
            el('p', { class: 'pp-hint pp-heal-st', role: 'status' },
              el('span', { class: `pp-heal-dot ${tone}`, ariaHidden: 'true' }),
              el('span', { textContent: healStatusText(healInstance) }))));
        }
        const near = view.actions.filter(a => a !== 'remove');
        if (near.length) parts.push(el('div', { class: 'pp-actions' }, ...buttons(near)));
        if (near.length < view.actions.length) tail.push(el('div', { class: 'pp-actions pp-quiet' }, ...buttons(['remove'])));
      } else if (view.actions.length) parts.push(el('div', { class: 'pp-actions' }, ...buttons(view.actions)));
    }
    const see = el('button', { type: 'button', class: 'pp-see', onclick: () => { deps.close(); deps.see(); } }, el('span', { textContent: t('See what Plus adds') }), el('span', { class: 'pp-arrow', ariaHidden: 'true', textContent: '→' }));
    see.dataset.focus = 'see';
    // A member: what Pro adds besides, on the same sheet's other side.
    const seePro = deps.tiers && has ? el('button', { type: 'button', class: 'pp-see', onclick: () => { deps.close(); deps.see(PRO_SECTIONS.skiron); } }, el('span', { textContent: t('See what Pro adds') }), el('span', { class: 'pp-arrow', ariaHidden: 'true', textContent: '→' })) : null;
    if (seePro) seePro.dataset.focus = 'see-pro';
    body.replaceChildren(...parts, el('div', { class: 'pp-foot' }, see, ...(seePro ? [seePro] : [])), ...tail);
    // A press that moves the keyboard (Remove to Keep, Keep back to Remove, a key replaced to Replace key): after the panel's own keeping.
    const to = focusNext;
    focusNext = null;
    if (to) queueMicrotask(() => {
      const target = body.querySelector<HTMLElement>(`[data-focus="${to}"]`);
      if (!target || !target.isConnected) return;
      target.focus({ preventScroll: true });
      if (to === 'key' && target instanceof HTMLInputElement && hint) target.select();
    });
  };
  return {
    build,
    focusFirst: body => { body.querySelector<HTMLElement>('[data-focus]')?.focus({ preventScroll: true }); },
    destroy: () => { gone = true; copies++; off(); offPatreon(); offHeal(); dropEntry(); window.clearTimeout(waitTimer); for (const id of timers) window.clearTimeout(id); timers.clear(); },
  };
}

/** The keyboard back on `anchor` when a closed pop-up took it along (the focus was in it, so it is now nowhere): never taken from elsewhere. */
export function restoreFocus(anchor: HTMLElement): void {
  const active = document.activeElement;
  if ((!active || active === document.body) && anchor.isConnected) anchor.focus({ preventScroll: true });
}

/** The status pop-up by the toolbar's Plus button (a browser with a key): its contents (`createStatusPop`) in a panel, the keyboard in and back out. */
function toggleStatus(anchor: HTMLElement): Panel | null {
  const member = plus();
  let panel: Panel | null = null;
  const draw = (_tools: HTMLElement, body: HTMLElement): void => { body.classList.add('pp-body'); pop.build(body); };
  const pop = createStatusPop({ member, redraw: () => { panel?.render(draw); }, close: () => { panel?.close(); }, see: at => { seePlus(anchor, at); }, doors, heal: plusHeal, tiers: plusTiers(), ent: () => plusEnt() });
  panel = togglePanel(anchor, { title: plusTiers() && member.state === 'on' && plusEnt() >= PRO_ENT ? PRO_NAME : PLUS_NAME, width: 340, align: 'right', onClose: () => { pop.destroy(); restoreFocus(anchor); } }, draw);
  if (!panel) { pop.destroy(); return null; }
  pop.focusFirst(panel.body);
  // A membership being checked: the pop-up asks the server once more as it opens (at most once a minute, `renew`).
  if (member.state === 'checking') member.renew();
  return panel;
}

/**
 * The toolbar's Plus button: the presentation of what Plus adds, or the status pop-up (`popView`), as `plusButtonAction` says. Only ever on
 * the visitor's own press.
 */
export function pressPlus(anchor: HTMLElement): void {
  if (plusButtonAction(plus().state) === 'sheet') { seePlus(anchor); return; }
  toggleStatus(anchor);
}

/**
 * A lock on the page (a Plus choice without Plus: the levels control's, the Depth pane's older history): the presentation of what Plus adds,
 * opened from `anchor`, whose access card takes a key. It changes nothing on the page. `at`: the section that lock is about (sheet.ts).
 */
export function togglePlus(anchor: HTMLElement, at?: string): void { seePlus(anchor, at); }
