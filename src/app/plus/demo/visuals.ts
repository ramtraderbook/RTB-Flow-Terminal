/**
 * The pictures of Plus's features, for the Plus page and the presentation's feature sections, drawn from the demo's made-up numbers and
 * labelled so: the history (the whole of it with Plus, the last 7 days free), the three layers side by side, two trader groups on one dollar
 * scale, and under the tiers the PnL positions (dots along the price, the 6-hour blocks under them). The groups are everyone beside the
 * profitable traders on the page before the tiers (as it always was), and under the tiers the +PnL traders beside the −PnL traders, the two
 * parts of everyone, as the real split draws those two on one dollar scale (everyone beside the +PnL traders takes a scale each there).
 * Still pictures: nothing moves, nothing is timed.
 */
import { t } from '../../i18n.ts';
import { PLUS_NAME } from '../name.ts';
import { HH, LIQ, ROW0, ROW_STEP, ROWS, SNAPS, STOP, bandIndex, whenData, type DemoData } from './data.ts';
import { compassPicture } from './compass.ts';
import { horizonPicture } from './horizon.ts';
import { DAY_HH, demoPositions, drawPositions, positionsBars } from './positions.ts';
import { add, dateLabel, dayLabel, money, monthLabel, sv, text } from './svg.ts';

export interface VisualHosts { history?: HTMLElement | null; layers?: HTMLElement | null; groups?: HTMLElement | null; positions?: HTMLElement | null; trades?: HTMLElement | null; compass?: HTMLElement | null; horizon?: HTMLElement | null; heal?: HTMLElement | null }

let healSvgSeq = 0;
let tradesSvgSeq = 0;
let visAnimSeq = 0;

const f1 = (v: number): string => v.toFixed(1);

/** Where the recorded history begins. */
const RECORDED_FROM = Date.UTC(2026, 2, 25);
/** The share of the line the free days take: wider than they are (a week of months), so the word fits. Its dates are the real ones. */
const FREE_SHARE = 0.2;

function historyPicture(s: SVGSVGElement, d: DemoData): void {
  const uid = `pdhs${++visAnimSeq}`;
  const Wv = 400, Hv = 150, x0 = 4, x1 = Wv - 4, ww = x1 - x0, mid = 52, half = 40;
  const last = 4, up: number[] = [], dn: number[] = [];
  let max = 1;
  for (let c = 0; c < SNAPS; c += 2) {
    const u = d.band[bandIndex(c, 0, LIQ, 0, last)]! + d.band[bandIndex(c, 0, STOP, 0, last)]!, w = d.band[bandIndex(c, 0, LIQ, 1, last)]! + d.band[bandIndex(c, 0, STOP, 1, last)]!;
    up.push(u); dn.push(w); max = Math.max(max, u, w);
  }
  const step = ww / up.length;
  const area = (arr: number[], sign: number): string => {
    let p = `M${x0},${mid}`;
    arr.forEach((v, i) => { const y = f1(mid + sign * v / max * half); p += `L${f1(x0 + i * step)},${y}L${f1(x0 + (i + 1) * step)},${y}`; });
    return `${p}L${x1},${mid}Z`;
  };
  const dUp = area(up, -1), dDn = area(dn, 1);
  const xB = x1 - ww * FREE_SHARE, pw = xB - x0, ty = 104, th = 20;

  // Defs: right-to-left scan beam gradient + clips separating static Free 7-day window from Plus historical reveal.
  const defs = add(s, 'defs');
  const grad = add(defs, 'linearGradient', { id: `${uid}-bm`, x1: '0%', y1: '0%', x2: '100%', y2: '0%' });
  add(grad, 'stop', { offset: '0%', class: 'pd-hl-s2' });
  add(grad, 'stop', { offset: '24%', class: 'pd-hl-s1' });
  add(grad, 'stop', { offset: '100%', class: 'pd-hl-s0' });

  const clipFree = add(defs, 'clipPath', { id: `${uid}-fr` });
  add(clipFree, 'rect', { x: f1(xB), y: 0, width: f1(x1 - xB + 2), height: Hv });
  const clipHist = add(defs, 'clipPath', { id: `${uid}-hs` });
  add(clipHist, 'rect', { x: x0, y: 0, width: f1(pw), height: Hv });
  const clipIn = add(defs, 'clipPath', { id: `${uid}-in` });
  add(clipIn, 'rect', { x: f1(xB), y: 0, width: f1(pw), height: Hv, class: 'pd-hs-sweep' });

  // Faint historical silhouette & hollow Plus bar underneath before the sweep unlocks it
  const ghost = add(s, 'g', { 'clip-path': `url(#${uid}-hs)`, class: 'pd-hs-ghost' });
  add(ghost, 'path', { d: dUp, class: 'pd-v-up' });
  add(ghost, 'path', { d: dDn, class: 'pd-v-dn' });
  add(s, 'rect', { x: x0, y: ty, width: f1(pw), height: th, rx: 3, class: 'pd-hs-track' });

  // Revealed Plus whole history (sweeps right -> left from 7-day boundary back to Mar 25)
  const histOuter = add(s, 'g', { 'clip-path': `url(#${uid}-hs)` });
  const revealed = add(histOuter, 'g', { 'clip-path': `url(#${uid}-in)` });
  add(revealed, 'rect', { x: x0, y: 8, width: f1(pw), height: 88, class: 'pd-hl-tint' });
  add(revealed, 'path', { d: dUp, class: 'pd-v-up' });
  add(revealed, 'path', { d: dDn, class: 'pd-v-dn' });
  add(revealed, 'rect', { x: x0, y: ty, width: f1(pw), height: th, rx: 3, class: 'pd-v-plus' });

  // Static Free 7-day window on the right (always full strength)
  const free = add(s, 'g', { 'clip-path': `url(#${uid}-fr)` });
  add(free, 'path', { d: dUp, class: 'pd-v-up' });
  add(free, 'path', { d: dDn, class: 'pd-v-dn' });

  add(s, 'line', { x1: x0, x2: x1, y1: mid + 0.5, y2: mid + 0.5, class: 'pd-v-mid' });
  add(s, 'rect', { x: f1(xB), y: ty, width: f1(x1 - xB), height: th, rx: 3, class: 'pd-v-free' });
  text(s, PLUS_NAME, { x: f1((x0 + xB) / 2), y: ty + 14, 'text-anchor': 'middle', class: 'pd-v-seg pd-v-seg-plus pd-hs-done' });
  text(s, t('Free'), { x: f1((xB + x1) / 2), y: ty + 14, 'text-anchor': 'middle', class: 'pd-v-seg' });
  add(s, 'line', { x1: f1(xB), x2: f1(xB), y1: 6, y2: ty + th + 4, class: 'pd-v-bnd' });

  // Luminous right-to-left scan beam sweeping xB -> x0
  const beam = add(s, 'g', { class: 'pd-hs-beam' });
  add(beam, 'rect', { x: f1(xB), y: 8, width: 26, height: ty + th - 8, fill: `url(#${uid}-bm)` });
  add(beam, 'line', { x1: f1(xB), x2: f1(xB), y1: 8, y2: ty + th, class: 'pd-hl-beam-ln' });
  add(beam, 'circle', { cx: f1(xB), cy: ty + th / 2, r: 3.1, class: 'pd-hl-beam-dot' });

  text(s, dateLabel(RECORDED_FROM), { x: x0, y: Hv - 4, 'text-anchor': 'start', class: 'pd-hs-done' });
  text(s, dateLabel(Date.now() - 7 * 86_400_000), { x: f1(xB), y: Hv - 4, 'text-anchor': 'middle' });
  text(s, t('Today'), { x: x1, y: Hv - 4, 'text-anchor': 'end' });
}

/** The rows within 9 % of the price at the last snapshot, two to a bucket, with their top and bottom on a picture of `top` to `bottom`. */
function bucketsNow(d: DemoData, top: number, bottom: number): { yP: number; rows: { r: number; r1: number; y0: number; y1: number }[] } {
  const P = d.price[HH - 1]!, lo = P * 0.91, hi = P * 1.09, yOf = (p: number): number => top + (hi - p) / (hi - lo) * (bottom - top);
  const rA = Math.ceil((lo - ROW0) / ROW_STEP), rB = Math.floor((hi - ROW0) / ROW_STEP) - 1, rows: { r: number; r1: number; y0: number; y1: number }[] = [];
  for (let r = rA; r <= rB; r += 2) { const r1 = Math.min(r + 1, rB); rows.push({ r, r1, y0: yOf(ROW0 + (r1 + 1) * ROW_STEP), y1: yOf(ROW0 + r * ROW_STEP) }); }
  return { yP: yOf(P), rows };
}

function layersPicture(s: SVGSVGElement, d: DemoData): void {
  const pw = 120, gap = 20, top = 24, bottom = 150, c = SNAPS - 1;
  const { yP, rows } = bucketsNow(d, top, bottom);
  const specs = [
    { title: t('Liquidations'), up: d.liqS, dn: d.liqL, marker: 'dot', tp: false },
    { title: t('Stops'), up: d.stopS, dn: d.stopL, marker: 'square', tp: false },
    { title: t('Take profits'), up: d.tpL, dn: d.tpS, marker: '', tp: true },
  ] as const;
  specs.forEach((spec, k) => {
    const ox = k * (pw + gap);
    text(s, spec.title, { x: ox, y: 13, class: 'pd-v-title' });
    add(s, 'rect', { x: ox + 0.5, y: top + 0.5, width: pw - 1, height: bottom - top - 1, class: 'pd-v-frame' });
    const buckets = rows.map(b => { let u = 0, w = 0; for (let j = b.r; j <= b.r1; j++) { u += spec.up[c * ROWS + j]!; w += spec.dn[c * ROWS + j]!; } return { ...b, u, d: w }; });
    let bmax = 1;
    for (const b of buckets) bmax = Math.max(bmax, b.u, b.d);
    const upCls = spec.tp ? 'pd-a' : 'pd-b', dnCls = spec.tp ? 'pd-b' : 'pd-a';
    const above = buckets.filter(b => b.y1 <= yP + 0.1), below = buckets.filter(b => b.y0 >= yP - 0.1).reverse();
    let totU = 0, totD = 0;
    for (const b of above) totU += b.u;
    for (const b of below) totD += b.d;
    const cmax = Math.max(totU, totD, 1), cw = pw - 6, bw = (pw - 6) * 0.45;
    const bar = (b: { y0: number; y1: number }, v: number): [string, string] => {
      const len = v / bmax * bw, yc = (b.y0 + b.y1) / 2;
      if (len < 0.5) return ['', ''];
      const path = spec.tp ? `M${ox + 1},${f1(yc)}h${f1(len)}` : `M${ox + 1},${f1(yc - 1.6)}h${f1(len)}v3.2h${f1(-len)}z`;
      let m = '';
      if (spec.marker && v / bmax > 0.4) { const x = ox + 1 + len + 3; m = spec.marker === 'dot' ? `M${f1(x - 2)},${f1(yc)}a2,2 0 1 0 4,0a2,2 0 1 0 -4,0` : `M${f1(x - 2)},${f1(yc - 2)}h4v4h-4z`; }
      return [path, m];
    };
    let dU = '', dD = '', mU = '', mD = '', cumU = 0, cumD = 0, cU = `M${ox},${f1(yP)}`, cD = cU;
    for (const b of above) { const [p, m] = bar(b, b.u); dU += p; mU += m; cumU += b.u; const x = f1(ox + cumU / cmax * cw); cU += `L${x},${f1(Math.min(yP, b.y1))}L${x},${f1(b.y0)}`; }
    for (const b of below) { const [p, m] = bar(b, b.d); dD += p; mD += m; cumD += b.d; const x = f1(ox + cumD / cmax * cw); cD += `L${x},${f1(Math.max(yP, b.y0))}L${x},${f1(b.y1)}`; }
    const barCls = spec.tp ? 'pd-tpb' : spec.marker === 'square' ? 'pd-bar pd-stop' : 'pd-bar';
    add(s, 'path', { d: dU || 'M0,0', class: `${barCls} ${upCls}` }); add(s, 'path', { d: dD || 'M0,0', class: `${barCls} ${dnCls}` });
    if (spec.marker) { add(s, 'path', { d: mU || 'M0,0', class: `pd-mk ${upCls}` }); add(s, 'path', { d: mD || 'M0,0', class: `pd-mk ${dnCls}` }); }
    const curve = spec.tp ? 'pd-tpc' : 'pd-cuml';
    add(s, 'path', { d: cU, class: `${curve} ${upCls}` }); add(s, 'path', { d: cD, class: `${curve} ${dnCls}` });
    add(s, 'line', { x1: ox, x2: ox + pw, y1: Math.round(yP) + 0.5, y2: Math.round(yP) + 0.5, class: 'pd-v-price' });
  });
}

function groupsPicture(s: SVGSVGElement, d: DemoData, tiers = false): void {
  // Two precise views of the same moment on one dollar scale. Before the tiers: everyone's liquidations and stops, and the profitable traders'
  // own. Under them: the +PnL traders' and the −PnL traders' (everyone's less the +PnL traders', row by row), as the real split draws them.
  // Animated: right cohort sweeps into view beside the left on the shared dollar scale, then a horizontal Plus comparison band glides
  // across both panels simultaneously to highlight the strongest short and long clusters at the exact same BTC price.
  const uid = `pdgr${++visAnimSeq}`;
  const pw = 186, gap = 28, top = 34, bottom = 172, c = SNAPS - 1;
  const { yP, rows } = bucketsNow(d, top, bottom);
  const share = (g: number, pf: number): number => tiers ? (g ? 1 - pf : pf) : (g ? pf : 1);
  const groups = (tiers ? [{ title: t('+PnL'), g: 0 }, { title: t('−PnL'), g: 1 }] : [{ title: t('Everyone'), g: 0 }, { title: t('+PnL'), g: 1 }]).map(({ title, g }) => {
    const parts = rows.map(b => {
      let lu = 0, su = 0, ld = 0, sd = 0;
      for (let j = b.r; j <= b.r1; j++) { const i = c * ROWS + j, kl = share(g, d.pfLiq[i]!), ks = share(g, d.pfStop[i]!); lu += d.liqS[i]! * kl; su += d.stopS[i]! * ks; ld += d.liqL[i]! * kl; sd += d.stopL[i]! * ks; }
      return { ...b, lu, su, ld, sd };
    });
    let up = 0, dn = 0;
    for (const b of parts) { if (b.y1 <= yP + 0.1) up += b.lu + b.su; if (b.y0 >= yP - 0.1) dn += b.ld + b.sd; }
    return { title, parts, up, dn };
  });
  let bmax = 1, cmax = 1;
  for (const gr of groups) { for (const b of gr.parts) bmax = Math.max(bmax, b.lu + b.su, b.ld + b.sd); cmax = Math.max(cmax, gr.up, gr.dn); }

  // Find strongest short (above price) and long (below price) rows so the comparison band pauses on real clusters.
  let bestUpY = top + (yP - top) * 0.45, bestUpV = -1;
  let bestDnY = yP + (bottom - yP) * 0.48, bestDnV = -1;
  for (const b of groups[1]!.parts) {
    const yc = (b.y0 + b.y1) / 2;
    if (b.y1 <= yP - 4 && yc >= top + 10 && b.lu + b.su > bestUpV) { bestUpV = b.lu + b.su; bestUpY = yc; }
    if (b.y0 >= yP + 4 && yc <= bottom - 10 && b.ld + b.sd > bestDnV) { bestDnV = b.ld + b.sd; bestDnY = yc; }
  }

  // Right-column reveal clipPath (sweeps left-to-right from ox=214 across width=186)
  const ox1 = pw + gap;
  const defs = add(s, 'defs');
  const clipC2 = add(defs, 'clipPath', { id: `${uid}-c2` });
  add(clipC2, 'rect', { x: ox1 - pw, y: top, width: pw, height: bottom - top, class: 'pd-gr-c2-sw' });
  const clipC2Bounds = add(defs, 'clipPath', { id: `${uid}-c2b` });
  add(clipC2Bounds, 'rect', { x: ox1, y: top, width: pw, height: bottom - top });

  const bar = (x: number, b: { y0: number; y1: number }, len: number): string => len < 0.4 ? '' : `M${f1(x)},${f1((b.y0 + b.y1) / 2 - 1.6)}h${f1(len)}v3.2h${f1(-len)}z`;
  groups.forEach((gr, k) => {
    const ox = k * (pw + gap), bw = pw * 0.42, cw = pw - 4;
    text(s, gr.title, { x: ox, y: 12, class: k ? 'pd-v-title pd-gr-c2-fade' : 'pd-v-title' });
    text(s, t('Max bar {value}', { value: money(Math.max(...gr.parts.map(b => Math.max(b.lu + b.su, b.ld + b.sd)))) }), { x: ox, y: 26, class: k ? 'pd-cap pd-gr-c2-fade' : 'pd-cap' });
    add(s, 'rect', { x: ox + 0.5, y: top + 0.5, width: pw - 1, height: bottom - top - 1, class: k ? 'pd-v-frame pd-gr-c2-box' : 'pd-v-frame' });
    const target = k ? add(add(s, 'g', { 'clip-path': `url(#${uid}-c2b)` }), 'g', { 'clip-path': `url(#${uid}-c2)` }) : s;
    let lU = '', sU = '', lD = '', sD = '', run = 0, lastY = yP, cU = `M${ox},${f1(yP)}`, cD = cU;
    for (const b of gr.parts.filter(b => b.y1 <= yP + 0.1)) {
      const a = b.lu / bmax * bw, z = b.su / bmax * bw; lU += bar(ox + 1, b, a); sU += bar(ox + 1 + a, b, z);
      run += b.lu + b.su; const x = f1(ox + run / cmax * cw); cU += `L${x},${f1(Math.min(lastY, b.y1))}L${x},${f1(b.y0)}`; lastY = b.y0;
    }
    const fU = `${cU}L${ox},${f1(lastY)}Z`;
    run = 0; lastY = yP;
    for (const b of gr.parts.filter(b => b.y0 >= yP - 0.1).reverse()) {
      const a = b.ld / bmax * bw, z = b.sd / bmax * bw; lD += bar(ox + 1, b, a); sD += bar(ox + 1 + a, b, z);
      run += b.ld + b.sd; const x = f1(ox + run / cmax * cw); cD += `L${x},${f1(Math.max(lastY, b.y0))}L${x},${f1(b.y1)}`; lastY = b.y1;
    }
    const fD = `${cD}L${ox},${f1(lastY)}Z`;
    add(target, 'path', { d: fU, class: 'pd-cumf pd-b' }); add(target, 'path', { d: fD, class: 'pd-cumf pd-a' });
    add(target, 'path', { d: lU || 'M0,0', class: 'pd-bar pd-b' }); add(target, 'path', { d: sU || 'M0,0', class: 'pd-bar pd-stop pd-b' });
    add(target, 'path', { d: lD || 'M0,0', class: 'pd-bar pd-a' }); add(target, 'path', { d: sD || 'M0,0', class: 'pd-bar pd-stop pd-a' });
    add(target, 'path', { d: cU, class: 'pd-cuml pd-b' }); add(target, 'path', { d: cD, class: 'pd-cuml pd-a' });
    add(s, 'line', { x1: ox, x2: ox + pw, y1: Math.round(yP) + 0.5, y2: Math.round(yP) + 0.5, class: 'pd-v-price' });
  });

  // Shared-price horizontal Plus comparison band gliding across both columns simultaneously
  const scan = add(s, 'g', { class: 'pd-gr-scan', style: `--gr-up:${f1(bestUpY - yP)}px;--gr-dn:${f1(bestDnY - yP)}px` });
  add(scan, 'rect', { x: 1, y: f1(yP - 5), width: pw - 2, height: 10, rx: 1.5, class: 'pd-gr-band' });
  add(scan, 'rect', { x: ox1 + 1, y: f1(yP - 5), width: pw - 2, height: 10, rx: 1.5, class: 'pd-gr-band' });
  add(scan, 'line', { x1: pw, x2: ox1, y1: f1(yP), y2: f1(yP), class: 'pd-gr-bridge' });
}

function positionsPicture(s: SVGSVGElement, d: DemoData): void {
  // The last three days: the price, a dot for each PnL position still open when its day ended, and under them the 6-hour blocks (the
  // outline first seen, the fill still open), as the positions layer and its pane draw them.
  // Animated chronologically left-to-right across the 3 days with a luminous Plus scan line (no extra <circle> nodes so dot count stays exact).
  const uid = `pdpo${++visAnimSeq}`;
  const Wv = 400, x0 = 4, x1 = Wv - 4, W = x1 - x0, top = 8, bottom = 116, mid = 152, half = 24, days = 3;
  const from = HH - days * DAY_HH, to = HH - 1, p = demoPositions(d);
  const x = (hh: number): number => x0 + (hh - from) / (to - from) * (x1 - x0);
  let lo = Infinity, hi = -Infinity;
  for (let i = from; i <= to; i++) { lo = Math.min(lo, d.price[i]!); hi = Math.max(hi, d.price[i]!); }
  for (let k = 0; k < p.n; k++) if (p.open[k] && p.hh[k]! >= from) { lo = Math.min(lo, p.price[k]!); hi = Math.max(hi, p.price[k]!); }
  const pad = (hi - lo) * 0.1, y = (price: number): number => top + (hi + pad - price) / (hi - lo + 2 * pad) * (bottom - top);

  const defs = add(s, 'defs');
  const grad = add(defs, 'linearGradient', { id: `${uid}-bm`, x1: '0%', y1: '0%', x2: '100%', y2: '0%' });
  add(grad, 'stop', { offset: '0%', class: 'pd-hl-s0' });
  add(grad, 'stop', { offset: '78%', class: 'pd-hl-s1' });
  add(grad, 'stop', { offset: '100%', class: 'pd-hl-s2' });
  const clipIn = add(defs, 'clipPath', { id: `${uid}-in` });
  add(clipIn, 'rect', { x: x0 - W, y: 0, width: W, height: mid + half + 6, class: 'pd-po-sweep' });

  for (let day = 1; day < days; day++) { const xd = f1(x(from + day * DAY_HH)); add(s, 'line', { x1: xd, x2: xd, y1: 2, y2: mid + half + 2, class: 'pd-v-day' }); }
  add(s, 'line', { x1: x0, x2: x1, y1: mid + 0.5, y2: mid + 0.5, class: 'pd-v-mid' });
  let trace = '';
  for (let i = from; i <= to; i++) trace += `${i === from ? 'M' : 'L'}${f1(x(i))},${f1(y(d.price[i]!))}`;
  add(s, 'path', { d: trace, class: 'pd-v-trace' });

  const revealed = add(s, 'g', { 'clip-path': `url(#${uid}-in)` });
  const bars = positionsBars(add(revealed, 'g'));
  drawPositions(p, { from, to, x, y, mid, half }, add(revealed, 'g', { class: 'pd-pdots' }), bars);

  // Luminous chronological scan line sweeping Nov 15 -> Today (rect + line only, zero extra <circle> elements)
  const beam = add(s, 'g', { class: 'pd-po-beam' });
  add(beam, 'rect', { x: x0 - 24, y: 4, width: 24, height: mid + half - 2, fill: `url(#${uid}-bm)` });
  add(beam, 'line', { x1: x0, x2: x0, y1: 4, y2: mid + half + 2, class: 'pd-hl-beam-ln' });

  for (let day = 0; day < days; day++) text(s, day === days - 1 ? t('Today') : dayLabel(from + day * DAY_HH), { x: f1(x(from + day * DAY_HH) + (day ? 3 : 0)), y: 188, 'text-anchor': 'start' });
}

function healPicture(s: SVGSVGElement): void {
  // Animated dual-wipe self-healing graphic: left & right live local recording, center 4-hour PC-off downtime gap
  // that sweeps cleanly from hatched void + flatlined CVD into full heatmap walls, candles, bubbles, liquidations,
  // continuous Spot/Perp CVD, and solid filled Local SQLite DB hour blocks.
  const uid = `pdhl${++healSvgSeq}`;
  const x0 = 4, x1 = 396, W = x1 - x0, gx0 = 135, gx1 = 266, gw = gx1 - gx0;
  const hmY = 21, hmH = 84;
  const cvdY = 113, cvdH = 60;
  const dbY = 181, dbH = 16;

  // Defs: diagonal hatch pattern, beam gradient, and exact dual-wipe clipPaths (in = healed, out = unhealed).
  const defs = add(s, 'defs');
  const pat = add(defs, 'pattern', { id: `${uid}-ht`, width: 7, height: 7, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' });
  add(pat, 'line', { x1: 0, y1: 0, x2: 0, y2: 7, class: 'pd-hl-hatch' });

  const grad = add(defs, 'linearGradient', { id: `${uid}-bm`, x1: '0%', y1: '0%', x2: '100%', y2: '0%' });
  add(grad, 'stop', { offset: '0%', class: 'pd-hl-s0' });
  add(grad, 'stop', { offset: '78%', class: 'pd-hl-s1' });
  add(grad, 'stop', { offset: '100%', class: 'pd-hl-s2' });

  // Revealed healed content inside gap: clip rect starts at x=4..135 (zero overlap with gap) and translates +131px to cover 135..266.
  const clipIn = add(defs, 'clipPath', { id: `${uid}-in` });
  add(clipIn, 'rect', { x: gx0 - gw, y: 0, width: gw, height: 226, class: 'pd-hl-sweep' });

  // Unhealed flatline/void inside gap: clip rect starts at x=135..266 and translates +131px to 266..397 (wiping off cleanly right at the beam).
  const clipOut = add(defs, 'clipPath', { id: `${uid}-out` });
  add(clipOut, 'rect', { x: gx0, y: 0, width: gw, height: 226, class: 'pd-hl-sweep' });

  // Strict gap bounds clip so translated overlays never bleed into recorded left/right segments.
  const clipGap = add(defs, 'clipPath', { id: `${uid}-gap` });
  add(clipGap, 'rect', { x: gx0, y: 0, width: gw, height: 226 });

  // Header strip (ample top clearance & generous pill width for all 12 languages)
  text(s, t('Heatmap, CVD & orders'), { x: x0, y: 13.5, class: 'pd-v-title' });
  const badgeG = add(s, 'g', { class: 'pd-hl-done' });
  add(badgeG, 'rect', { x: x1 - 122, y: 2.5, width: 122, height: 15, rx: 7.5, class: 'pd-hl-pill-bg' });
  add(badgeG, 'path', { d: `M${x1 - 113},10.1 l2.2,2.2 l4.3,-4.6`, class: 'pd-hl-pill-ck' });
  text(badgeG, t('Local DB · 48 h'), { x: x1 - 103, y: 13.1, class: 'pd-hl-pill-tx' });

  // Panel frames + subtle guide lines
  add(s, 'rect', { x: x0 + 0.5, y: hmY + 0.5, width: W - 1, height: hmH - 1, class: 'pd-v-frame' });
  for (const gy of [hmY + 21, hmY + 42, hmY + 63]) add(s, 'line', { x1: x0 + 1, x2: x1 - 1, y1: gy + 0.5, y2: gy + 0.5, class: 'pd-hl-grid' });
  add(s, 'rect', { x: x0 + 0.5, y: cvdY + 0.5, width: W - 1, height: cvdH - 1, class: 'pd-v-frame' });
  add(s, 'line', { x1: x0 + 1, x2: x1 - 1, y1: cvdY + cvdH * 0.5 + 0.5, y2: cvdY + cvdH * 0.5 + 0.5, class: 'pd-hl-grid' });

  // Realistic heatmap liquidity walls (horizontal shelves) across [x0+1, x1-1]
  const walls: { y: number; h: number; a: number; b: number; side: 'b' | 'a'; str: 'hi' | 'md' | 'lo' }[] = [
    { y: hmY + 10, h: 4.5, a: 6, b: 394, side: 'a', str: 'hi' },
    { y: hmY + 20, h: 3.5, a: 28, b: 340, side: 'a', str: 'md' },
    { y: hmY + 29, h: 3, a: 96, b: 394, side: 'a', str: 'lo' },
    { y: hmY + 15, h: 2.5, a: 144, b: 256, side: 'a', str: 'md' },
    { y: hmY + 56, h: 3, a: 6, b: 310, side: 'b', str: 'lo' },
    { y: hmY + 65, h: 4.5, a: 18, b: 394, side: 'b', str: 'hi' },
    { y: hmY + 75, h: 3.5, a: 74, b: 388, side: 'b', str: 'md' },
    { y: hmY + 51, h: 2.8, a: 150, b: 282, side: 'b', str: 'md' },
  ];

  // 18 candlesticks: 6 left, 6 inside gap, 6 right
  const cPath = [60, 56, 59, 53, 55, 50, 52, 57, 62, 58, 54, 48, 46, 49, 44, 41, 45, 39, 36];
  const candles = Array.from({ length: 18 }, (_, i) => {
    const cx = x0 + 11 + i * ((W - 22) / 17);
    const o = hmY + cPath[i]!, c = hmY + cPath[i + 1]!;
    const hi = Math.min(o, c) - 4 - ((i * 7) % 5), lo = Math.max(o, c) + 4 + ((i * 5) % 4);
    return { cx, o, c, hi, lo, up: c <= o, inGap: cx >= gx0 && cx <= gx1 };
  });

  // Helper to draw horizontal wall segments clipped to an x range [lo, hi]
  const drawWallsIn = (parent: Element, lo: number, hi: number): void => {
    for (const w of walls) {
      const a = Math.max(w.a, lo), b = Math.min(w.b, hi);
      if (b <= a) continue;
      add(parent, 'rect', { x: f1(a), y: f1(w.y), width: f1(b - a), height: f1(w.h), rx: 1, class: `pd-hl-wall pd-${w.side} pd-hl-${w.str}` });
    }
  };
  const drawCandle = (parent: Element, cd: (typeof candles)[number]): void => {
    const cls = cd.up ? 'pd-b' : 'pd-a';
    add(parent, 'line', { x1: f1(cd.cx), x2: f1(cd.cx), y1: f1(cd.hi), y2: f1(cd.lo), class: `pd-hl-wick ${cls}` });
    add(parent, 'rect', { x: f1(cd.cx - 3.6), y: f1(Math.min(cd.o, cd.c)), width: 7.2, height: f1(Math.max(2.4, Math.abs(cd.c - cd.o))), rx: 0.8, class: `pd-hl-body ${cls}` });
  };

  // Recorded left & right heatmap segments (always visible)
  const staticHm = add(s, 'g');
  drawWallsIn(staticHm, x0 + 1, gx0);
  drawWallsIn(staticHm, gx1, x1 - 1);
  for (const cd of candles) if (!cd.inGap) drawCandle(staticHm, cd);
  // Subtle live orders outside gap
  add(staticHm, 'circle', { cx: 68, cy: hmY + 46, r: 4.5, class: 'pd-pdot pd-b pd-z1' });
  add(staticHm, 'circle', { cx: 334, cy: hmY + 37, r: 5, class: 'pd-pdot pd-b pd-z1' });

  // CVD curves (Spot = blue, Perp = amber) kept strictly below cvdY + 18 so top-left legend never overlaps any curve
  const spotPts: [number, number][] = [
    [6, 144], [26, 138], [48, 142], [72, 135], [96, 139], [116, 145], [135, 149],
    [154, 157], [174, 163], [194, 152], [216, 144], [238, 138], [254, 134], [266, 137],
    [288, 133], [312, 130], [338, 134], [366, 129], [394, 127],
  ];
  const perpPts: [number, number][] = [
    [6, 156], [26, 152], [48, 158], [72, 150], [96, 155], [116, 160], [135, 163],
    [154, 168], [174, 162], [194, 168], [216, 157], [238, 150], [254, 154], [266, 149],
    [288, 146], [312, 149], [338, 143], [366, 146], [394, 141],
  ];
  const poly = (pts: readonly [number, number][]): string => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${f1(x)},${f1(y)}`).join('');
  const leftSpot = spotPts.slice(0, 7), midSpot = spotPts.slice(6, 14), rightSpot = spotPts.slice(13);
  const leftPerp = perpPts.slice(0, 7), midPerp = perpPts.slice(6, 14), rightPerp = perpPts.slice(13);

  // Recorded left & right CVD segments (always visible)
  const staticCvd = add(s, 'g');
  add(staticCvd, 'path', { d: poly(leftSpot), class: 'pd-hl-spot' });
  add(staticCvd, 'path', { d: poly(rightSpot), class: 'pd-hl-spot' });
  add(staticCvd, 'path', { d: poly(leftPerp), class: 'pd-hl-perp' });
  add(staticCvd, 'path', { d: poly(rightPerp), class: 'pd-hl-perp' });
  // Compact CVD legend top-left inside CVD pane
  add(staticCvd, 'circle', { cx: 12, cy: cvdY + 9, r: 2.3, class: 'pd-hl-spot-dot' });
  text(staticCvd, t('Spot'), { x: 17, y: cvdY + 12, class: 'pd-hl-leg' });
  add(staticCvd, 'circle', { cx: 47, cy: cvdY + 9, r: 2.3, class: 'pd-hl-perp-dot' });
  text(staticCvd, t('Perp'), { x: 52, y: cvdY + 12, class: 'pd-hl-leg' });

  // Local DB 12-hour segmented bar aligned with chart & gap ([gx0, gx1] = blocks 4..7)
  const slotW = W / 12;
  const staticDb = add(s, 'g');
  for (let i = 0; i < 12; i++) {
    const bx = x0 + i * slotW + 1.5, bw = slotW - 3;
    const isGap = i >= 4 && i <= 7;
    add(staticDb, 'rect', { x: f1(bx), y: dbY, width: f1(bw), height: dbH, rx: 2.5, class: isGap ? 'pd-hl-db-hole' : 'pd-hl-db-live' });
  }

  // ---- UNHEALED GAP LAYER (wipes away cleanly ahead of the scan beam) ----
  const gapOuter = add(s, 'g', { 'clip-path': `url(#${uid}-gap)` });
  const unhealed = add(gapOuter, 'g', { 'clip-path': `url(#${uid}-out)` });
  // Hatched downtime void in heatmap + CVD
  add(unhealed, 'rect', { x: gx0, y: hmY + 1, width: gw, height: hmH - 2, class: 'pd-hl-void' });
  add(unhealed, 'rect', { x: gx0, y: hmY + 1, width: gw, height: hmH - 2, fill: `url(#${uid}-ht)` });
  add(unhealed, 'rect', { x: gx0, y: cvdY + 1, width: gw, height: cvdH - 2, class: 'pd-hl-void' });
  add(unhealed, 'rect', { x: gx0, y: cvdY + 1, width: gw, height: cvdH - 2, fill: `url(#${uid}-ht)` });
  // Stark CVD flatlines across gap (matching Karl's screenshot!)
  const sL = leftSpot.at(-1)![1], sR = rightSpot[0]![1];
  const pL = leftPerp.at(-1)![1], pR = rightPerp[0]![1];
  add(unhealed, 'path', { d: `M${gx0},${sL}H${gx1}V${sR}`, class: 'pd-hl-flat pd-hl-spot' });
  add(unhealed, 'path', { d: `M${gx0},${pL}H${gx1}V${pR}`, class: 'pd-hl-flat pd-hl-perp' });

  // Crisp centered "PC off" pill fades smoothly out as the sweep begins (widened for all 12 languages)
  const pcOff = add(gapOuter, 'g', { class: 'pd-hl-off' });
  const pcX = gx0 + gw / 2;
  add(pcOff, 'rect', { x: f1(pcX - 45), y: hmY + 32, width: 90, height: 20, rx: 10, class: 'pd-hl-off-bg' });
  add(pcOff, 'path', { d: `M${f1(pcX - 34)},${hmY + 39.2} a4,4 0 1 0 4.6,0 M${f1(pcX - 31.7)},${hmY + 37.5} v4.2`, class: 'pd-hl-off-ic' });
  text(pcOff, t('PC off'), { x: f1(pcX + 6), y: hmY + 45.5, 'text-anchor': 'middle', class: 'pd-hl-off-tx' });

  // ---- HEALED GAP LAYER (reveals smoothly behind the scan beam) ----
  const healed = add(gapOuter, 'g', { 'clip-path': `url(#${uid}-in)` });
  // Subtle Plus wash tint marking recovered window
  add(healed, 'rect', { x: gx0, y: hmY + 1, width: gw, height: hmH - 2, class: 'pd-hl-tint' });
  add(healed, 'rect', { x: gx0, y: cvdY + 1, width: gw, height: cvdH - 2, class: 'pd-hl-tint' });
  drawWallsIn(healed, gx0, gx1);
  for (const cd of candles) if (cd.inGap) drawCandle(healed, cd);
  // Recovered large-trade bubbles & liquidation diamonds inside healed gap
  add(healed, 'circle', { cx: 179, cy: hmY + 62, r: 6.2, class: 'pd-pdot pd-a pd-z1' });
  add(healed, 'circle', { cx: 235, cy: hmY + 46, r: 7, class: 'pd-pdot pd-b pd-z1' });
  add(healed, 'path', { d: `M194,${hmY + 69 - 4.5} l4.5,4.5 l-4.5,4.5 l-4.5,-4.5 Z`, class: 'pd-hl-liq pd-a' });
  add(healed, 'path', { d: `M248,${hmY + 36 - 4.5} l4.5,4.5 l-4.5,4.5 l-4.5,-4.5 Z`, class: 'pd-hl-liq pd-b' });
  // Recovered continuous CVD curves
  add(healed, 'path', { d: poly(midSpot), class: 'pd-hl-spot' });
  add(healed, 'path', { d: poly(midPerp), class: 'pd-hl-perp' });
  // Filled Plus hour cells inside Local DB bar
  for (let i = 4; i <= 7; i++) {
    const bx = x0 + i * slotW + 1.5, bw = slotW - 3;
    add(healed, 'rect', { x: f1(bx), y: dbY, width: f1(bw), height: dbH, rx: 2.5, class: 'pd-hl-db-healed' });
  }
  // Hairline boundary guides on gap edges
  add(healed, 'line', { x1: gx0 + 0.5, x2: gx0 + 0.5, y1: hmY + 1, y2: dbY + dbH, class: 'pd-hl-edge' });
  add(healed, 'line', { x1: gx1 - 0.5, x2: gx1 - 0.5, y1: hmY + 1, y2: dbY + dbH, class: 'pd-hl-edge' });

  // ---- LUMINOUS SCAN BEAM (sweeps gx0 -> gx1 synced with dual clipPaths) ----
  const beam = add(s, 'g', { class: 'pd-hl-beam' });
  add(beam, 'rect', { x: gx0 - 24, y: hmY + 1, width: 24, height: dbY + dbH - hmY - 1, fill: `url(#${uid}-bm)` });
  add(beam, 'line', { x1: gx0, x2: gx0, y1: hmY + 1, y2: dbY + dbH, class: 'pd-hl-beam-ln' });
  add(beam, 'path', { d: `M${gx0 - 3.2},${cvdY + cvdH + 2.4} l3.2,3 l3.2,-3`, class: 'pd-hl-pill-ck' });
  add(beam, 'circle', { cx: gx0, cy: dbY + dbH / 2, r: 3.2, class: 'pd-hl-beam-dot' });

  // Footer labels under DB bar (aligned cleanly with left / healed / right; Live dot sits on the right so longer languages never collide)
  const cy = 210;
  add(s, 'ellipse', { cx: 10, cy: cy - 3.5, rx: 5, ry: 2.1, class: 'pd-hl-db-ic' });
  add(s, 'path', { d: `M5,${cy - 3.5} v7 a5,2.1 0 0 0 10,0 v-7`, class: 'pd-hl-db-ic' });
  add(s, 'path', { d: `M5,${cy} a5,2.1 0 0 0 10,0`, class: 'pd-hl-db-ic' });
  text(s, t('Local database'), { x: 19, y: cy + 3, 'text-anchor': 'start', class: 'pd-hl-foot' });
  text(s, t('Healed by Plus'), { x: f1((gx0 + gx1) / 2), y: cy + 3, 'text-anchor': 'middle', class: 'pd-hl-foot-plus pd-hl-done' });
  text(s, t('Live'), { x: x1 - 9, y: cy + 3, 'text-anchor': 'end', class: 'pd-hl-foot' });
  add(s, 'circle', { cx: x1 - 3, cy: cy - 0.5, r: 2.5, class: 'pd-hl-live-dot' });
}

/** Deterministic pseudo-random in [0, 1) for crisp reproducible footprint rows and volume bars. */
const trHash = (n: number): number => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

function tradesPicture(s: SVGSVGElement): void {
  // Animated right-to-left Plus history reveal: rightmost 3 candles show the free last 24 h (footprint, volume/delta,
  // large-trade bubble and liquidation diamond); left 7 candles start as bare grey price bars before a luminous Plus
  // scan beam sweeps backward from the "24 h ago" divider to Nov 2026, unlocking full footprint clusters, volume/delta
  // bars, large-trade bubbles and liquidation diamonds.
  const uid = `pdtr${++tradesSvgSeq}`;
  const x0 = 4, x1 = 396, W = x1 - x0, bx = 276, pw = bx - x0;
  const chY = 21, chH = 102, volY = 129, volH = 38, barY = 175, barH = 10, footY = 201;
  const novLabel = monthLabel(Date.UTC(2026, 10, 1));

  const defs = add(s, 'defs');
  // Beam wake trails to the right of the vertical line because the beam sweeps right -> left (extending history back).
  const grad = add(defs, 'linearGradient', { id: `${uid}-bm`, x1: '0%', y1: '0%', x2: '100%', y2: '0%' });
  add(grad, 'stop', { offset: '0%', class: 'pd-hl-s2' });
  add(grad, 'stop', { offset: '24%', class: 'pd-hl-s1' });
  add(grad, 'stop', { offset: '100%', class: 'pd-hl-s0' });

  // Dual-wipe clipPaths translating 0 -> -272px inside strict historical bounds [4, 276].
  const clipIn = add(defs, 'clipPath', { id: `${uid}-in` });
  add(clipIn, 'rect', { x: bx, y: 0, width: pw, height: 212, class: 'pd-tr-sweep' });
  const clipOut = add(defs, 'clipPath', { id: `${uid}-out` });
  add(clipOut, 'rect', { x: x0, y: 0, width: pw, height: 212, class: 'pd-tr-sweep' });
  const clipHist = add(defs, 'clipPath', { id: `${uid}-hist` });
  add(clipHist, 'rect', { x: x0, y: 0, width: pw, height: 212 });

  // Header strip
  text(s, t('Footprint, flow & orders'), { x: x0, y: 13.5, class: 'pd-v-title' });
  const badgeG = add(s, 'g', { class: 'pd-tr-done' });
  add(badgeG, 'rect', { x: x1 - 126, y: 2.5, width: 126, height: 15, rx: 7.5, class: 'pd-hl-pill-bg' });
  add(badgeG, 'path', { d: `M${x1 - 117},10.1 l2.2,2.2 l4.3,-4.6`, class: 'pd-hl-pill-ck' });
  text(badgeG, t('Back to {month}', { month: novLabel }), { x: x1 - 107, y: 13.1, class: 'pd-hl-pill-tx' });

  // Panel frames & subtle guide lines
  add(s, 'rect', { x: x0 + 0.5, y: chY + 0.5, width: W - 1, height: chH - 1, class: 'pd-v-frame' });
  for (const gy of [chY + 25, chY + 51, chY + 77]) add(s, 'line', { x1: x0 + 1, x2: x1 - 1, y1: gy + 0.5, y2: gy + 0.5, class: 'pd-hl-grid' });
  add(s, 'rect', { x: x0 + 0.5, y: volY + 0.5, width: W - 1, height: volH - 1, class: 'pd-v-frame' });
  add(s, 'line', { x1: x0 + 1, x2: x1 - 1, y1: volY + 19.5, y2: volY + 19.5, class: 'pd-hl-grid' });

  // 10 candles (7 historical Plus candles left of bx=276, 3 Free 24 h candles right of bx=276)
  const slot = 38, cPath = [64, 53, 59, 44, 36, 48, 60, 50, 40, 49, 34];
  const vols = [0.46, 0.52, 0.78, 0.92, 0.72, 0.86, 0.68, 0.64, 0.76, 0.94];
  const candles = Array.from({ length: 10 }, (_, i) => {
    const left = 10 + i * slot, spine = left + 9;
    const o = chY + cPath[i]!, c = chY + cPath[i + 1]!;
    const hi = Math.min(o, c) - 6 - (i % 3), lo = Math.max(o, c) + 6 + ((i + 1) % 3);
    return { i, left, spine, o, c, hi, lo, up: c <= o, free: i >= 7, vol: vols[i]!, buyShare: 0.36 + 0.32 * trHash(i + 17) };
  });

  const drawBareCandle = (parent: Element, cd: (typeof candles)[number]): void => {
    add(parent, 'line', { x1: f1(cd.spine), x2: f1(cd.spine), y1: f1(cd.hi), y2: f1(cd.lo), class: 'pd-tr-ghost-w' });
    add(parent, 'rect', { x: f1(cd.spine - 2.8), y: f1(Math.min(cd.o, cd.c)), width: 5.6, height: f1(Math.max(3, Math.abs(cd.c - cd.o))), rx: 0.7, class: 'pd-tr-ghost-b' });
  };

  const drawRichCandle = (parent: Element, cd: (typeof candles)[number]): void => {
    const cls = cd.up ? 'pd-b' : 'pd-a';
    add(parent, 'line', { x1: f1(cd.spine), x2: f1(cd.spine), y1: f1(cd.hi), y2: f1(cd.lo), class: `pd-hl-wick ${cls}` });
    add(parent, 'rect', { x: f1(cd.spine - 2.8), y: f1(Math.min(cd.o, cd.c)), width: 5.6, height: f1(Math.max(3, Math.abs(cd.c - cd.o))), rx: 0.7, class: `pd-hl-body ${cls}` });
    // Horizontal footprint cluster rows fanning off the right side of the candle spine
    const rows = Math.max(5, Math.min(8, Math.round((cd.lo - cd.hi) / 4.4))), rh = (cd.lo - cd.hi) / rows;
    for (let r = 0; r < rows; r++) {
      const mid = 1 - Math.abs((r + 0.5) / rows - 0.5) * 1.15;
      const v = 0.28 + 0.72 * mid * (0.42 + 0.58 * trHash(cd.i * 31 + r * 7));
      const side = trHash(cd.i * 19 + r * 5);
      const len = 4 + v * 17.5;
      const tone = side > 0.6 ? 'pd-b pd-tr-fp-hi' : side < 0.4 ? 'pd-a pd-tr-fp-hi' : 'pd-tr-fp-neu';
      add(parent, 'rect', { x: f1(cd.spine + 4.4), y: f1(cd.hi + r * rh + 0.6), width: f1(len), height: f1(Math.max(1.8, rh - 1.2)), rx: 0.6, class: `pd-tr-fp ${tone}` });
    }
    // Stacked buy/sell volume & delta bar in lower panel
    const vh = cd.vol * (volH - 8), buyH = vh * cd.buyShare, askH = vh - buyH;
    const vx = cd.left + 6, vw = 21, vb = volY + volH - 2;
    add(parent, 'rect', { x: f1(vx), y: f1(vb - vh), width: vw, height: f1(askH), class: 'pd-tr-vol pd-a' });
    add(parent, 'rect', { x: f1(vx), y: f1(vb - buyH), width: vw, height: f1(buyH), class: 'pd-tr-vol pd-b' });
  };

  // Large-trade bubbles & liquidation diamonds
  const marks: readonly { i: number; at: 'hi' | 'lo'; kind: 'bubble' | 'diamond'; buy: boolean; r: number }[] = [
    { i: 0, at: 'lo', kind: 'diamond', buy: false, r: 4.2 },
    { i: 2, at: 'hi', kind: 'bubble', buy: true, r: 6.4 },
    { i: 3, at: 'hi', kind: 'diamond', buy: true, r: 4.5 },
    { i: 5, at: 'lo', kind: 'bubble', buy: false, r: 6.2 },
    { i: 6, at: 'lo', kind: 'diamond', buy: false, r: 4.5 },
    { i: 8, at: 'lo', kind: 'diamond', buy: false, r: 4.4 },
    { i: 9, at: 'hi', kind: 'bubble', buy: true, r: 6.4 },
  ];
  const drawMark = (parent: Element, m: (typeof marks)[number]): void => {
    const cd = candles[m.i]!, mx = cd.spine;
    const my = m.at === 'hi' ? cd.hi - m.r - 2.5 : cd.lo + m.r + 2.5;
    const side = m.buy ? 'pd-b' : 'pd-a';
    if (m.kind === 'bubble') {
      add(parent, 'circle', { cx: f1(mx), cy: f1(my), r: f1(m.r), class: `pd-pdot ${side} pd-z1` });
    } else {
      add(parent, 'path', { d: `M${f1(mx)},${f1(my - m.r)} l${f1(m.r)},${f1(m.r)} l${f1(-m.r)},${f1(m.r)} l${f1(-m.r)},${f1(-m.r)} Z`, class: `pd-hl-liq ${side}` });
    }
  };

  // Static Free 24 h zone (candles 7..9 always rich)
  const freeG = add(s, 'g');
  for (const cd of candles) if (cd.free) drawRichCandle(freeG, cd);
  for (const m of marks) if (candles[m.i]!.free) drawMark(freeG, m);

  // Bottom timeline bar static track + Free right segment
  add(s, 'rect', { x: x0, y: barY, width: pw - 2, height: barH, rx: 3, class: 'pd-tr-track' });
  add(s, 'rect', { x: bx + 1, y: barY, width: x1 - bx - 1, height: barH, rx: 3, class: 'pd-tr-free-bar' });

  // Unrevealed historical layer (bare grey price candles only, wiping away right -> left ahead of beam)
  const histOuter = add(s, 'g', { 'clip-path': `url(#${uid}-hist)` });
  const unrevealed = add(histOuter, 'g', { 'clip-path': `url(#${uid}-out)` });
  for (const cd of candles) if (!cd.free) drawBareCandle(unrevealed, cd);

  // Revealed Plus historical layer (tint + rich footprint + volume/delta + bubbles + diamonds + Plus timeline bar)
  const revealed = add(histOuter, 'g', { 'clip-path': `url(#${uid}-in)` });
  add(revealed, 'rect', { x: x0 + 1, y: chY + 1, width: pw - 1, height: chH - 2, class: 'pd-hl-tint' });
  add(revealed, 'rect', { x: x0 + 1, y: volY + 1, width: pw - 1, height: volH - 2, class: 'pd-hl-tint' });
  for (const cd of candles) if (!cd.free) drawRichCandle(revealed, cd);
  for (const m of marks) if (!candles[m.i]!.free) drawMark(revealed, m);
  add(revealed, 'rect', { x: x0, y: barY, width: pw - 2, height: barH, rx: 3, class: 'pd-tr-plus-bar' });

  // Subtle Volume & delta label inside top-left of volume panel (candles 0..1 bar heights stay <= 21 px so top 13 px is open)
  text(s, t('Volume & delta'), { x: x0 + 6, y: volY + 10.5, class: 'pd-hl-leg' });

  // Vertical dashed "24 h ago" divider line
  add(s, 'line', { x1: bx + 0.5, x2: bx + 0.5, y1: chY + 1, y2: barY + barH + 2, class: 'pd-tr-div' });

  // Luminous Plus right-to-left scan beam
  const beam = add(s, 'g', { class: 'pd-tr-beam' });
  add(beam, 'rect', { x: bx, y: chY + 1, width: 26, height: barY + barH - chY - 1, fill: `url(#${uid}-bm)` });
  add(beam, 'line', { x1: bx, x2: bx, y1: chY + 1, y2: barY + barH, class: 'pd-hl-beam-ln' });
  add(beam, 'circle', { cx: bx, cy: barY + barH / 2, r: 3.1, class: 'pd-hl-beam-dot' });

  // Footer timeline labels
  text(s, novLabel, { x: x0, y: footY, 'text-anchor': 'start', class: 'pd-hl-foot' });
  text(s, PLUS_NAME, { x: f1((x0 + bx) / 2), y: footY, 'text-anchor': 'middle', class: 'pd-hl-foot-plus pd-tr-done' });
  text(s, t('24 h ago'), { x: bx, y: footY, 'text-anchor': 'middle', class: 'pd-hl-foot' });
  text(s, t('Free'), { x: f1((bx + x1) / 2), y: footY, 'text-anchor': 'middle', class: 'pd-tr-foot-free' });
}

/** Each picture's frame (its size, so its room is kept before it is drawn), its name for a screen reader, and its drawing. */
const PICTURES = {
  history: { h: 150, cls: 'pd-vis pd-hl pd-hs', name: () => t('Timeline: the whole history with Plus, the last 7 days free'), draw: historyPicture },
  layers: { h: 156, cls: 'pd-vis pd-ch', name: () => t('Liquidations, stops and take profits as three separate layers'), draw: layersPicture },
  groups: { h: 178, cls: 'pd-vis pd-ch pd-hl pd-gr', name: () => t('Everyone and +PnL traders: liquidation and stop levels at each price, on one dollar scale'), draw: groupsPicture },
  positions: { h: 192, cls: 'pd-vis pd-hl pd-po', name: () => t('PnL positions: a dot for each position still open when its day ended, at entry price and opening time along the price, and per 6 hours the positions seen and those still open'), draw: positionsPicture },
  trades: { h: 208, cls: 'pd-vis pd-hl pd-tr', name: () => t('Trade history on the chart: BTC footprint, volume, delta, large trades and liquidations extended back to November 2026 with Plus'), draw: tradesPicture },
  compass: { h: 211, cls: 'pd-vis pd-cp', name: () => t('The Compass: seven zones from Deep value to Extreme risk, an example line through them, and a gauge that says where a day or a price stands'), draw: compassPicture },
  horizon: { h: 211, cls: 'pd-vis pd-cp', name: () => t('Horizon: an example price up to today, the outer and inner ranges for the next two years, and ten example paths through them, eight of which end inside the outer range'), draw: horizonPicture },
  heal: { h: 222, cls: 'pd-vis pd-hl', name: () => t('Self-healing local history: downtime gap in heatmap, CVD flow, orders and local SQLite database filled automatically by Plus'), draw: healPicture },
} as const;

/** The groups' picture under the tiers: the +PnL traders beside the −PnL traders on one dollar scale, as the real split draws them. */
const TIERS_GROUPS = { name: () => t('+PnL and −PnL traders: liquidation and stop levels at each price, on one dollar scale'), draw: (s: SVGSVGElement, d: DemoData): void => { groupsPicture(s, d, true); } };

/**
 * Draw the pictures into the hosts given (each optional; the PnL positions' only under the tiers, which alone give it a host), each with its
 * "Illustrative data" label under it: their frames at once, what they show as soon as the made-up numbers are here (`whenData`). `destroy()`
 * stops waiting and takes them out again. `tiers` (the page passes `plusTiers()`): the groups' picture of the tiers (`TIERS_GROUPS`); without
 * it every picture is the one it always was.
 */
export function mountVisuals(hosts: VisualHosts, opts: { tiers?: boolean } = {}): { destroy(): void } {
  const placed: Element[] = [], pending: { svg: SVGSVGElement; draw: (s: SVGSVGElement, d: DemoData) => void }[] = [];
  for (const key of ['history', 'layers', 'groups', 'positions', 'trades', 'compass', 'horizon', 'heal'] as const) {
    const host = hosts[key];
    if (!host) continue;
    const p = key === 'groups' && opts.tiers === true ? { ...PICTURES.groups, ...TIERS_GROUPS } : PICTURES[key];
    const svg = sv('svg', { viewBox: `0 0 400 ${p.h}`, class: p.cls, role: 'img', 'aria-label': p.name(), 'aria-busy': 'true' });
    const box = document.createElement('div');
    box.className = 'pd-visual';
    const label = document.createElement('p');
    label.className = 'pd-vis-tag';
    label.textContent = t('Illustrative data');
    box.append(svg, label);
    host.append(box);
    placed.push(box);
    pending.push({ svg, draw: p.draw });
  }
  let gone = false;
  const stop = pending.length ? whenData(d => { if (gone) return; for (const { svg, draw } of pending) { draw(svg, d); svg.removeAttribute('aria-busy'); } }) : () => {};
  return { destroy() { gone = true; stop(); for (const box of placed.splice(0)) box.remove(); } };
}
