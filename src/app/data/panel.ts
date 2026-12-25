/**
 * The Data window: the recorded data sets, each with what it is, a sample of its rows, and (the $100 tier) a download of the days chosen as a ZIP
 * of CSV files. Opened from the status bar and from a pane's own button, and by anyone from the Plus sheet, who sees the samples.
 */
import './data.css';
import { el } from '../dom.ts';
import { openPanel, openedPanel, type Panel } from '../ui.ts';
import { t } from '../i18n.ts';
import { currentCoin } from '../coin.ts';
import { historyUrl, RECORDED_COINS } from '../history-url.ts';
import { historyUrls, readIndex } from '../liq-history.ts';
import { liqLevelsUrl } from '../liq-url.ts';
import { venueLabel } from '../venues.ts';
import { markOf } from '../venue-marks.ts';
import { PATREON } from '../plus/config.ts';
import { joinLink } from '../plus/present.ts';
import { pressLogin } from '../plus/patreon.ts';
import { plus } from '../plus/pass.ts';
import { coinHas, dataBase, dataPass, mayDownload } from './access.ts';
import { HEADERS, isHourly, SETS, type SetId } from './csv.ts';
import { bytesText, countDays, DAY_MS, dayOf, dayText, fitDays, mostDays, readDay, type Days, type Span } from './days.ts';
import { downloads, saveFile, savesAsItGoes } from './job.ts';
import type { FromWorker, SampleAnswer, ToWorker } from './messages.ts';

const HOUR_MS = 3_600_000;
interface SetWords { name: string; often: string; what: string; file: string }
const words: Readonly<Record<SetId, SetWords>> = {
  book: { name: t('Order book'), often: t('Every minute'), what: t('Bids and asks resting at each price, averaged over the minute.'), file: 'order-book' },
  flow: { name: t('Taker flow'), often: t('Every second'), what: t('Dollars bought and sold at market.'), file: 'taker-flow' },
  footprint: { name: t('Footprint'), often: t('Every minute'), what: t('Dollars bought and sold at market, at each price.'), file: 'footprint' },
  trades: { name: t('Large trades'), often: t('Every order'), what: t('Large market orders: the side, price and size of each.'), file: 'large-trades' },
  liquidations: { name: t('Liquidations'), often: t('Every order'), what: t('Liquidations the exchanges reported: the side, price and size of each.'), file: 'liquidations' },
  oi: { name: t('Open interest'), often: t('Every minute'), what: t('Open interest on each exchange.'), file: 'open-interest' },
  levels: { name: t('Liquidation levels'), often: t('Every half hour'), what: t('Dollars of Hyperliquid positions that would be liquidated at each distance from the price.'), file: 'liquidation-levels' },
};
const setsOf = (coin: string): SetId[] => SETS.filter(s => coinHas(coin, s));
/** Where a set begins when that is after the recording did (BTC's first days). */
const BEGAN: Partial<Record<SetId, number>> = { trades: Date.UTC(2026, 10, 2), footprint: Date.UTC(2026, 10, 3) };

/** What the window shows, kept while the page is open. */
const chosen: { set: SetId; coin: string; market: string; days: Days | null } = { set: 'book', coin: '', market: '', days: null };

/** What the servers say of a coin's data: its markets, the newest public hour, the levels' distances, the days there are (a member's) and the newest hour. */
interface Known { markets: string[]; books: string[]; hour: number; edges: number[]; hours: Span | null; levels: Span | null; last: number }

async function json(url: string, pass: string | null = null): Promise<Record<string, unknown> | null> {
  try {
    const answer = await fetch(url, { cache: 'no-cache', signal: AbortSignal.timeout(15_000), ...(pass ? { headers: { authorization: `Bearer ${pass}` } } : {}) });
    const body: unknown = answer.ok ? await answer.json() : null;
    return body && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : null;
  } catch { return null; }
}
const texts = (v: unknown): string[] => Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
const times = (v: unknown): number[] => Array.isArray(v) ? v.filter((x): x is number => Number.isSafeInteger(x)) : [];
const yesterday = (): number => dayOf(Date.now()) - DAY_MS;

async function look(coin: string): Promise<Known | null> {
  const base = historyUrl(coin), members = dataBase(coin), levels = coin === 'BTC' ? historyUrls(liqLevelsUrl()) : null, pass = dataPass();
  if (!base) return null;
  const [latest, list, index] = await Promise.all([json(`${base}/latest.json`), pass && members ? json(`${members}/hours.json`, pass) : null, levels ? json(levels.index).then(readIndex) : null]);
  const hour = latest?.last;
  if (!latest || typeof hour !== 'number' || !Number.isSafeInteger(hour)) return null;
  const steps = latest.steps, hours = times(list?.hours), newest = hours[hours.length - 1];
  return {
    markets: texts(latest.trades), books: steps && typeof steps === 'object' ? Object.keys(steps) : [], hour, edges: [...index?.edges ?? []], last: newest ?? hour,
    hours: newest === undefined ? null : { first: dayOf(hours[0]!), last: Math.min(yesterday(), dayOf(newest)) },
    levels: index?.first != null ? { first: dayOf(index.first), last: yesterday() } : null,
  };
}

/** A market as the page names it: its exchange, and Spot where it is one. */
function marketName(id: string): string {
  const m = markOf(id);
  return m.spot || m.family === 'coinbase' ? `${venueLabel(m.family)} ${t('Spot')}` : venueLabel(m.family);
}

let open: { panel: Panel; show: (set: SetId) => void } | null = null;

/** Open the window, at a set when one is named; a press on what opened it closes it. `recording`: the status bar's words on this browser's own recording, where that has no room for them. */
export function openData(anchor: HTMLElement, set?: SetId, recording: readonly { readonly text: string; readonly tip: string }[] = []): void {
  if (open && openedPanel() === open.panel) {
    if (set === undefined || set === chosen.set) open.panel.close(); else open.show(set);
    return;
  }
  if (set) chosen.set = set;
  const here = currentCoin().coin, coinNow = RECORDED_COINS.includes(here) ? here : 'BTC';
  if (chosen.coin !== coinNow) { chosen.coin = coinNow; chosen.market = ''; }
  downloads.clear();

  let known: Known | null = null, failed = false, sample: SampleAnswer | null = null, asked = 0, worker: Worker | null = null, closed = false, loads = 0, member = mayDownload();

  /** The days there are of the set shown, or null. */
  const spanNow = (): Span | null => {
    const whole = isHourly(chosen.set) ? known?.hours : known?.levels;
    if (!whole) return null;
    const first = Math.max(whole.first, (chosen.coin === 'BTC' ? BEGAN[chosen.set] : undefined) ?? 0);
    return first <= whole.last ? { first, last: whole.last } : null;
  };
  const fit = (chose: 'from' | 'to' = 'to'): Days | null => {
    const span = spanNow();
    return span && (chosen.days = fitDays(chosen.days ?? { from: span.last, to: span.last }, span, mostDays(chosen.set, savesAsItGoes()), chose));
  };
  const marketsOf = (): string[] => chosen.set === 'book' ? known?.books ?? [] : chosen.set === 'oi' || chosen.set === 'levels' ? [] : known?.markets ?? [];
  const wanted = (): string[] | null => chosen.market && marketsOf().includes(chosen.market) ? [chosen.market] : null;

  const unread = (): SampleAnswer => ({ t: 'sample', id: asked, rows: null, csv: '', bytes: 0, packed: 0 });
  const ask = (): void => {
    sample = null;
    const id = ++asked, hourly = isHourly(chosen.set), levels = historyUrls(liqLevelsUrl());
    if (!known) return;
    if (!hourly && (!levels || !known.edges.length)) { sample = unread(); return; }
    if (!worker) {
      worker = new Worker(new URL('./data.worker.ts', import.meta.url), { type: 'module' });
      const take = (answer: SampleAnswer): void => { sample = answer; if (!closed) { paintSample(); paintFoot(); } };
      worker.onmessage = (event: MessageEvent<FromWorker>) => { if (event.data.t === 'sample' && event.data.id === asked) take(event.data); };
      worker.onerror = () => take(unread());
    }
    const message: ToWorker = { t: 'sample', id, set: chosen.set, url: hourly ? `${historyUrl(chosen.coin)}/m1/${known.hour}.bin` : levels!.day(dayText(yesterday())), markets: wanted(), edges: hourly ? null : known.edges };
    worker.postMessage(message);
  };

  const table = el('div', { class: 'data-sample' }), foot = el('div', { class: 'data-foot' });
  const save = el('button', { type: 'button', class: 'data-save', textContent: t('Save sample'), tip: t('Up to 1,000 rows as a CSV file') });
  save.onclick = () => { if (sample?.csv) saveFile(`${chosen.coin.toLowerCase()}-${words[chosen.set].file}-sample.csv`, [sample.csv], 'text/csv'); };
  const paintSample = (): void => {
    const rows = sample?.rows;
    save.disabled = !rows?.length;
    const head = el('tr', {}, ...HEADERS[chosen.set].map(name => el('th', { textContent: name })));
    const lines = (rows ?? []).map(row => el('tr', {}, ...row.map(cell => el('td', { textContent: cell }))));
    // A column of numbers stands at its right edge, its name with it.
    HEADERS[chosen.set].forEach((_, i) => {
      if (!rows?.length || !rows.every(row => /^(-?\d+(\.\d+)?)?$/.test(row[i] ?? ''))) return;
      for (const line of [head, ...lines]) (line.children[i] as HTMLElement | undefined)?.classList.add('num');
    });
    table.replaceChildren(el('table', {}, el('thead', {}, head), el('tbody', {}, ...lines)));
    if (!lines.length) table.append(el('p', { class: 'data-wait', textContent: failed || (sample && !rows) ? t('The sample could not be read.') : sample ? t('Nothing in the last hour.') : t('Loading…') }));
  };

  const running = (): string => { const s = downloads.state; return s.at === 'running' ? `${Math.floor(s.share * 100)} % · ${bytesText(s.bytes)}` : ''; };
  const login = (before: string): HTMLElement => el('span', { class: 'data-login' }, before ? `${before} ` : '', el('button', { type: 'button', textContent: t('Log in with Patreon'), onclick: () => { pressLogin(); } }));
  const paintFoot = (): void => {
    const state = downloads.state;
    if (state.at === 'running') {
      const width = `${(state.share * 100).toFixed(1)}%`, held = foot.querySelector<HTMLElement>('.data-progress i');
      if (held) { held.style.width = width; foot.querySelector('.data-figure')!.textContent = running(); return; }
      const bar = el('i'); bar.style.width = width;
      foot.replaceChildren(el('span', { class: 'data-progress', ariaHidden: 'true' }, bar), el('span', { class: 'data-figure', textContent: running() }), el('button', { type: 'button', textContent: t('Cancel'), onclick: () => downloads.cancel() }));
      return;
    }
    if (!member) {
      foot.replaceChildren(el('span', { class: 'data-say', textContent: t('Downloads are part of {tier} on Patreon.', { tier: PATREON.tier }) }), joinLink('data-go'),
        // Also how a Plus member who moved up to that tier gets its pass now: the one held says Plus until it is renewed.
        login(t('Already a member?')));
      return;
    }
    const days = fit();
    let say = '', warn = false;
    if (state.at === 'done') {
      const n = state.missing;
      say = [t('Saved {name}', { name: state.name }), n === 0 ? '' : state.hourly ? t('Hours not recorded: {n}', { n }) : t('Days not recorded: {n}', { n })].filter(Boolean).join(' · ');
    } else if (state.at === 'failed') {
      warn = true;
      say = state.why === 'refused' ? t('The server refused the download. Log in with Patreon again.') : state.why === 'large' ? t('Too large for one file. Choose fewer days.') : state.why === 'disk' ? t('The file could not be saved.') : t('The server did not answer. Try again.');
    } else if (days) {
      const n = countDays(days), per = sample ? sample.packed * (isHourly(chosen.set) ? 24 : 1) : 0;
      say = [n === 1 ? dayText(days.from) : t('{n} days', { n }), per > 0 ? t('about {size}', { size: bytesText(per * n) }) : '', t('CSV files in a ZIP')].filter(Boolean).join(' · ');
    } else if (known || failed) { warn = true; say = t('The server did not answer. Try again.'); }
    foot.replaceChildren(el('span', { class: `data-say${warn ? ' warn' : ''}`, textContent: say }), ...(state.at === 'failed' && state.why === 'refused' ? [login('')] : []), el('button', { type: 'button', class: 'data-go', textContent: t('Download'), disabled: !days, onclick: start }));
  };

  const start = (): void => {
    const days = fit(), hourly = isHourly(chosen.set), levels = historyUrls(liqLevelsUrl());
    if (!known || !days || !mayDownload() || (!hourly && !levels)) return;
    const markets = wanted();
    void downloads.start({
      t: 'download', set: chosen.set, coin: chosen.coin, name: `${chosen.coin.toLowerCase()}-${words[chosen.set].file}${markets ? `-${markets[0]!.split(':')[0]}` : ''}`,
      file: hourly ? `${chosen.coin.toLowerCase()}/${chosen.set}/{}.bin` : levels!.day('{}'), from: days.from, to: days.to + DAY_MS, markets, edges: hourly ? null : known.edges, last: known.last,
    });
  };

  /** The days: from, to, and the ranges most asked for. */
  const dayFields = (span: Span): HTMLElement[] => {
    const most = mostDays(chosen.set, savesAsItGoes()), whole = countDays({ from: span.first, to: span.last }), inputs: Partial<Record<'from' | 'to', HTMLInputElement>> = {};
    const presets = [1, 7, 30].filter(n => n <= most && n <= whole), quick = el('div', { class: 'seg data-quick' });
    const sync = (): void => {
      const d = chosen.days!;
      inputs.from!.value = dayText(d.from); inputs.to!.value = dayText(d.to);
      [...quick.children].forEach((b, i) => b.classList.toggle('on', d.to === span.last && countDays(d) === presets[i]));
      downloads.clear(); paintFoot();
    };
    const field = (end: 'from' | 'to', name: string): HTMLElement => {
      const input = inputs[end] = el('input', { type: 'date', min: dayText(span.first), max: dayText(span.last) });
      // Taken once it is whole and left alone: a date typed part by part passes through years long gone.
      input.onchange = () => { const day = readDay(input.value); if (day >= span.first && day <= span.last) { chosen.days = { ...chosen.days!, [end]: day }; fit(end); sync(); } };
      input.onblur = () => { if (chosen.days && input.value !== dayText(chosen.days[end])) input.value = dayText(chosen.days[end]); };
      return el('label', { tip: t('Whole UTC days, at most {n} at a time', { n: most }) }, el('span', { textContent: name }), input);
    };
    for (const n of presets) quick.append(el('button', { type: 'button', textContent: n === 1 ? t('Yesterday') : t('{n} days', { n }), onclick: () => { chosen.days = { from: span.last - (n - 1) * DAY_MS, to: span.last }; fit(); sync(); } }));
    const fields = [field('from', t('First day')), field('to', t('Last day')), quick];
    fit();
    inputs.from!.value = dayText(chosen.days!.from); inputs.to!.value = dayText(chosen.days!.to);
    [...quick.children].forEach((b, i) => b.classList.toggle('on', chosen.days!.to === span.last && countDays(chosen.days!) === presets[i]));
    return fields;
  };

  const build = (tools: HTMLElement, body: HTMLElement): void => {
    const sets = setsOf(chosen.coin);
    if (recording.length) tools.replaceChildren(el('p', { class: 'data-here' }, ...recording.map(word => el('span', { textContent: word.text, tip: word.tip }))));
    if (!sets.includes(chosen.set)) chosen.set = sets[0]!;
    const item = (s: SetId): HTMLElement => {
      const b = el('button', { type: 'button', class: s === chosen.set ? 'data-item on' : 'data-item', onclick: () => show(s) }, el('span', { textContent: words[s].name }), el('small', { textContent: words[s].often }));
      b.dataset.focus = `set:${s}`;
      if (s === chosen.set) b.setAttribute('aria-current', 'true');
      return b;
    };
    const coin = el('select', { ariaLabel: t('Coin') });
    for (const c of RECORDED_COINS) coin.append(new Option(c, c));
    coin.value = chosen.coin; coin.dataset.focus = 'coin';
    coin.onchange = () => { chosen.coin = coin.value; chosen.market = ''; void load(); };
    const list = el('nav', { class: 'data-list', ariaLabel: t('Data') }, coin, el('h4', { textContent: t('Exchanges') }), ...sets.filter(isHourly).map(item),
      ...(sets.includes('levels') ? [el('h4', { textContent: venueLabel('hyperliquid') }), item('levels')] : []));

    const form = el('div', { class: 'data-form' }), markets = marketsOf();
    if (markets.length) {
      const select = el('select');
      select.append(new Option(t('All markets'), ''));
      for (const id of markets) select.append(new Option(marketName(id), id));
      select.value = wanted()?.[0] ?? ''; select.dataset.focus = 'market';
      select.onchange = () => { chosen.market = select.value; downloads.clear(); ask(); paintSample(); paintFoot(); };
      form.append(el('label', {}, el('span', { textContent: t('Market') }), select));
    }
    const span = member ? spanNow() : null;
    if (span) form.append(...dayFields(span));
    body.replaceChildren(el('div', { class: 'data-win' }, list, el('div', { class: 'data-detail' },
      el('h3', { textContent: words[chosen.set].name }), el('p', { class: 'data-what', textContent: words[chosen.set].what }),
      el('div', { class: 'data-sample-head' }, el('h4', { textContent: t('Sample') }), save), table, form, foot)));
    paintSample(); paintFoot();
  };
  const show = (s: SetId): void => {
    if (s !== chosen.set) { chosen.set = s; downloads.clear(); ask(); }
    panel.render(build);
  };
  const load = async (): Promise<void> => {
    const coin = chosen.coin, mine = ++loads;
    known = null; failed = false; sample = null; asked++; panel.render(build);
    const got = await look(coin);
    if (closed || mine !== loads) return;
    known = got; failed = got === null;
    ask(); panel.render(build);
  };

  const stopPlus = plus().subscribe(() => { if (mayDownload() !== member) { member = !member; void load(); } });
  const panel: Panel = openPanel(anchor, { title: t('Data'), width: 880, align: 'edge', stays: true, onClose: () => { closed = true; open = null; worker?.terminate(); downloads.onChange = () => {}; stopPlus(); } }, build);
  panel.root.classList.add('data-panel');
  open = { panel, show };
  downloads.onChange = () => { if (downloads.state.at !== 'running') foot.replaceChildren(); paintFoot(); };
  void load();
}
