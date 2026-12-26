/**
 * What Plus and Pro add, said once for the app's presentation sheet (sheet.ts) and the Plus page (page.ts): the switch between the two, the hero, the
 * feature sections (each with a host for its picture), and the strip of what stays free. Page elements only; the two surfaces place and style them.
 * Each side is a short list of its own (Karl, 2026-12-24: "so that people don't have to endlessly scroll in plus and then are confused where plus ends
 * and Pro starts"), parted by the view its things are found in (Karl, 2026-12-24: from the Compass it went on to the Live view's "without a title, a
 * division, or anything between them"): each part under that view's name, the view on the screen first.
 */
import { el } from '../dom.ts';
import { language, t } from '../i18n.ts';
import { skironMark } from '../inner/skiron-mark.ts';
import { COMPASS_SECTION, FREE_DAYS, HORIZON_SECTION, PADDLE, PATREON, PRO_SECTIONS, horizonInPlus, plusFree, plusOnSale, plusTiers } from './config.ts';
import { PLUS_NAME, PRO_NAME } from './name.ts';
import { inMacro, knobMark, whereName, type Where } from './where.ts';

/** The site's own address: buying, the terms and the other pages a seller owes are there, whoever serves the app (a copy served elsewhere too). */
export const SITE = 'https://liquiditymapper.com/';
/** The Plus page on the site (Paddle's checkout lives there alone), and the pages a seller owes its buyers. */
export const SITE_PLUS = `${SITE}plus/`;
export const SITE_LEGAL = { terms: `${SITE}terms/`, privacy: `${SITE}privacy/`, refunds: `${SITE}refunds/` } as const;
/** The source code. */
export const SOURCE = 'https://github.com/Karlheinzniebuhr/LiquidityMapperFast';

const money = (usd: number): string => new Intl.NumberFormat(language(), { style: 'currency', currency: 'USD', maximumFractionDigits: Number.isInteger(usd) ? 0 : 2 }).format(usd);
/**
 * What the hero's pill says Plus is today: under the tiers its monthly price through Patreon; while Plus is free without them (owner's
 * decision, 2026-11-24) free for now; else its monthly price while it is on sale, else that gift keys alone open it.
 */
export const availability = (): string => plusTiers() ? t('{price} a month through Patreon', { price: money(PATREON.monthlyUsd) })
  : plusFree() ? t('Free for now') : plusOnSale() && PADDLE.monthly.usd > 0 ? t('{price} a month', { price: money(PADDLE.monthly.usd) }) : t('Gift keys only today');
/** Under the tiers, the offer beside "Join on Patreon": the price, and the higher tier that includes Plus. */
export const patreonOffer = (): string => t('Plus is {price} a month through Patreon. The {tier} tier, {inner} a month, includes it.', { price: money(PATREON.monthlyUsd), tier: PATREON.tier, inner: money(PATREON.tierUsd) });
/** The link to Patreon's membership page, where Plus is joined (a new tab; only ever followed by the visitor's own click). */
export const joinLink = (cls: string): HTMLAnchorElement => el('a', { class: cls, href: PATREON.join, target: '_blank', rel: 'noopener', textContent: t('Join on Patreon') });

/** The two plans, as the switch at the top names them. */
export type Side = 'plus' | 'pro';
const costs = (side: Side): string => money(side === 'pro' ? PATREON.tierUsd : PATREON.monthlyUsd);
/** The price alone, beside the phone sheet's one button. */
export const monthly = (side: Side = 'plus'): string => t('{price} a month', { price: costs(side) });

/**
 * The switch between Plus and Pro: one of the two is lit, never both, and what lies under it is that plan's alone. The arrows move it, as they do between
 * tabs. `panels`: the ids of what each shows.
 */
export function sideSwitch(panels: Readonly<Record<Side, string>>, pick: (side: Side) => void): { root: HTMLElement; set(side: Side): void } {
  const key = (side: Side): HTMLButtonElement => {
    const b = el('button', { type: 'button', class: 'px-side-key', id: `${panels[side]}-key`, onclick: () => pick(side) },
      el('span', { class: 'px-side-name' }, el('b', { textContent: side === 'pro' ? PRO_NAME : PLUS_NAME }), el('span', { class: 'px-side-price', textContent: costs(side) })), el('i', { class: 'px-side-led', ariaHidden: 'true' }));
    b.setAttribute('role', 'tab'); b.setAttribute('aria-controls', panels[side]); return b;
  };
  const keys = { plus: key('plus'), pro: key('pro') }, root = el('div', { class: 'px-sides', ariaLabel: `${PLUS_NAME} | ${PRO_NAME}` }, el('span', { class: 'px-side-thumb', ariaHidden: 'true' }), keys.plus, keys.pro);
  root.setAttribute('role', 'tablist');
  root.addEventListener('keydown', event => {
    const to = event.key === 'ArrowRight' || event.key === 'End' ? 'pro' : event.key === 'ArrowLeft' || event.key === 'Home' ? 'plus' : null; if (!to) return;
    event.preventDefault(); pick(to); keys[to].focus({ preventScroll: true });
  });
  return { root, set: side => { root.dataset.side = side; for (const s of ['plus', 'pro'] as const) { keys[s].setAttribute('aria-selected', String(s === side)); keys[s].tabIndex = s === side ? 0 : -1; } } };
}

/** The phone sheet's title: its first section's, the trader groups side by side, which the Liq tab's Plus key asked about (2026-12-07). */
export const PHONE_TITLE = 'px-f-groups';

/** The hero: what Plus is, in a line and a half. `extra` goes in its row of pills and buttons. */
export function hero(titleId: string, ...extra: HTMLElement[]): HTMLElement {
  const macro = plusTiers() && inMacro();
  return el('header', { class: 'px-hero' },
    el('h1', { id: titleId, textContent: macro ? t('Rare signals on your phone') : t('More context for Hyperliquid BTC') }),
    el('p', { class: 'px-sub', textContent: macro ? t('A message when the Compass signals and, in the Live view, the whole BTC liquidation-level history and trader groups side by side.')
      : plusTiers() ? t('The whole BTC liquidation-level history, trader groups side by side, and the PnL positions on the chart.')
      : t('Full liquidation history, stops, take profits and trader groups.') }),
    el('div', { class: 'px-avail' }, el('span', { class: 'px-pill', textContent: availability() }), ...extra));
}
/** Pro's own: what it is for, and that it holds all of Plus (`toPlus` turns the switch there). */
export function proHero(titleId: string, toPlus: () => void, ...extra: HTMLElement[]): HTMLElement {
  const macro = inMacro() && !horizonInPlus();
  return el('header', { class: 'px-hero px-hero-pro' },
    el('h1', { id: titleId, textContent: macro ? t('See the range of the next two years') : t('Be ready for the next hour') }),
    el('p', { class: 'px-sub', textContent: macro ? t('How far Bitcoin\'s price could move over the next two years, with Argus and Skiron watching the next hour.')
      : t('Where liquidations would land, a warning on your phone when a bigger move is likely, and what is unusual right now.') }),
    el('div', { class: 'px-avail' }, el('button', { type: 'button', class: 'px-pill px-incl', onclick: toPlus }, el('span', { class: 'px-check', ariaHidden: 'true' }), el('span', { textContent: t('Everything in Plus is included') })), ...extra));
}

/**
 * The feature sections: words, and a host for each one's picture (the demo module's visuals). Under the tiers what Plus adds: the whole
 * Depth history, trader groups side by side, the PnL positions and the trade history on the chart; the positions named as the Chart deck's button (its picture: dots along the price and
 * the 6-hour blocks under them, `positions`); stops and take profits are free then, so their section and picture go (`layers` null). Without
 * the tiers there is no positions section and no host for it (`positions` null). On a phone (`phone`, under the tiers alone) each is a picture
 * with a sentence under it, the trader groups first: theirs is the lock a phone shows (the Liq tab's), and what is drawn on a computer only
 * says so in words alone (2026-12-07).
 */
export interface Features {
  root: HTMLElement[];
  hosts: { history: HTMLElement; layers: HTMLElement | null; groups: HTMLElement; positions: HTMLElement | null; trades: HTMLElement | null; compass: HTMLElement | null; horizon: HTMLElement | null; heal: HTMLElement | null };
  setFirst(first: number | null): void;
  /** The id of the first section's title, which is a phone sheet's own. */
  first: string;
}
const sectionOf = (id: string, title: string, words: HTMLElement[], vis: HTMLElement | null): HTMLElement => {
  const s = el('section', { class: vis ? 'px-feat' : 'px-feat px-words' }, el('div', { class: 'px-feat-text' }, el('h2', { id, textContent: title }), ...words), ...(vis ? [vis] : []));
  s.setAttribute('aria-labelledby', id);
  return s;
};
/**
 * What is found in one view, under that view's name. The name stays at the top while its part scrolls by, so at every section of it one can see where
 * that thing is.
 */
const part = (side: Side, where: Where, ...inside: HTMLElement[]): HTMLElement => {
  const id = `px-in-${side}-${where}`, mark = el('span', { class: 'px-part-mark', ariaHidden: 'true' }); mark.innerHTML = knobMark(where);
  const p = el('section', { class: 'px-part' }, el('header', { class: 'px-part-head' }, mark, el('h2', { id, textContent: whereName(where) })), ...inside); p.setAttribute('aria-labelledby', id);
  for (const s of inside) s.querySelector('h2')?.setAttribute('aria-level', '3'); return p;
};
/** Horizon (macro/horizon-view.ts), on the side of the plan that opens it. The picture is an example (demo/horizon.ts). */
const horizonSection = (vis: HTMLElement): HTMLElement => sectionOf(HORIZON_SECTION, t('Horizon'), [
  el('p', { textContent: t('The range Bitcoin\'s price could move in over the next two years. It is updated after every daily close from what followed days like today in Bitcoin\'s past.') }),
  el('p', { textContent: t('Point at a day to read its range. The fan shows its record: how many of 100 prices ended inside, beside the number it aims for. It is a range, never a target.') })], vis);

/** Pro's sections and the hosts of their pictures: the Guide's own moving ones, but for the list of the data sets (pro-pictures.ts). */
export interface ProFeatures { root: HTMLElement[]; hosts: { skiron: HTMLElement; argus: HTMLElement; stripe: HTMLElement; horizon: HTMLElement | null; data: HTMLElement } }
/** What Pro adds to Plus: in the view on the screen, in both (the strip of lights and the Data window are in either's bottom bar), and in the other. `samples`: opens the Data window, where a sample of each set is anyone's (null: not here). */
export function proFeatures(samples: (() => void) | null): ProFeatures {
  const host = (cls = ''): HTMLElement => el('div', { class: `px-vis${cls}` }), macro = inMacro();
  const hosts: ProFeatures['hosts'] = { skiron: host(' px-moves'), argus: host(' px-moves'), stripe: host(' px-moves'), horizon: horizonInPlus() ? null : host(), data: host() };
  // Skiron with its mark (inner/skiron-mark.ts) before the name.
  const skiron = sectionOf(PRO_SECTIONS.skiron, 'Skiron', [
    el('p', { textContent: t('If liquidations happen in the next hour, at what prices would they land? Skiron draws the answer for Bitcoin beside the price, separating forced buying and selling, and updates it every minute.') }),
    el('p', { textContent: t('Replay a past hour with its saved map and see where the liquidations actually landed.') })], hosts.skiron);
  const mark = el('span', { class: 'px-mark', ariaHidden: 'true' }), title = skiron.querySelector('h2'); mark.innerHTML = skironMark(24); title?.replaceChildren(mark, 'Skiron');
  const argus = sectionOf(PRO_SECTIONS.argus, t('Argus warnings'), [
    el('p', { textContent: t('Argus warns when the price is likely to move more in the next hour than in the last. You can also get the warning on your phone by push notification or Telegram, even with the page closed.') }),
    el('p', { class: 'px-note', textContent: t('It never says which way. Some warnings don\'t come true.') })], hosts.argus);
  const stripe = sectionOf(PRO_SECTIONS.stripe, t('Argus anomalies'), [
    el('p', { textContent: t('A strip of lights in the bottom bar shows what is unusual now: heavy buying or selling, many liquidations at once, the whole market moving together.') }),
    el('p', { textContent: t('On a computer. The Design Studio has seven looks for it, from round lamps to a split-flap board.') })], hosts.stripe);
  const data = sectionOf(PRO_SECTIONS.data, t('Recorded data to download'), [
    el('p', { textContent: t('Seven sets of recorded data, by the day, as CSV files in a ZIP.') }),
    ...(samples ? [el('p', {}, el('button', { type: 'button', class: 'px-link', textContent: t('See a sample of each'), onclick: samples }))] : [])], hosts.data);
  // Argus's two stand one after the other, with nothing else between them: both are in either view (Karl, 2026-12-25).
  const live = part('pro', 'live', skiron), both = part('pro', 'both', stripe, argus, data), year = hosts.horizon ? [part('pro', 'macro', horizonSection(hosts.horizon))] : [];
  return { hosts, root: macro ? [...year, both, live] : [live, both, ...year] };
}

/** `stage`: the demo of the levels, which opens what is found in the Live view. */
export function features(day: (time: number) => string, phone = false, stage: HTMLElement | null = null): Features {
  const host = (): HTMLElement => el('div', { class: 'px-vis' });
  const tiers = plusTiers(), hosts = { history: host(), layers: tiers ? null : host(), groups: host(), positions: tiers && !phone ? host() : null, trades: tiers ? host() : null, compass: tiers ? host() : null, horizon: tiers && horizonInPlus() ? host() : null, heal: tiers && !phone ? host() : null };
  const since = el('p', {});
  // While Plus is free without the tiers there is no "without Plus": the whole history is everyone's.
  const setFirst = (first: number | null): void => {
    since.textContent = plusFree() && !plusTiers()
      ? (first !== null ? t('Every snapshot since {date}, about every half hour.', { date: day(first) }) : t('Every snapshot since recording began, about every half hour.'))
      // Under the tiers the free part said as the server keeps it: today and the 7 UTC days before (Sol r3, P3-6).
      : plusTiers() ? (first !== null ? t('Every snapshot since {date}, about every half hour. Without Plus, today and the previous {n} UTC days.', { date: day(first), n: FREE_DAYS })
        : t('Every snapshot since recording began, about every half hour. Without Plus, today and the previous {n} UTC days.', { n: FREE_DAYS }))
        : first !== null ? t('Every snapshot since {date}, about every half hour. Without Plus, the last {n} days.', { date: day(first), n: FREE_DAYS })
          : t('Every snapshot since recording began, about every half hour. Without Plus, the last {n} days.', { n: FREE_DAYS });
  };
  setFirst(null);
  const section = sectionOf;
  // The older trade history on the chart (archive/chart-history.ts), with its animated footprint/volume/orders visual.
  const trades = (): HTMLElement => section('px-f-trades', t('Trade history on the chart'), [el('p', { textContent: t('BTC\'s footprint, flow, large trades and liquidations back to November 2026, from the eleven markets this site records. Without Plus, the last day.') })], hosts.trades);
  // The Compass (macro/compass-view.ts) is everyone's; what a membership adds is that its signals come to a phone (away/). The picture is an example (demo/compass-phone.ts).
  const compass = (): HTMLElement => section(COMPASS_SECTION, t('Compass signals on your phone'), [
    el('p', { textContent: t('When Bitcoin\'s daily close enters Value, Deep value, Cycle risk or Extreme risk, you can get a message by push notification, Telegram or both, even with the page closed.') }),
    el('p', { textContent: t('That usually happens once or twice a year. Messages go out shortly after midnight UTC. The Compass itself is free for everyone.') })], hosts.compass);
  // What Plus opens in each view, that of the view on the screen first.
  const demo = stage ? [stage] : [], macro = inMacro(), parted = (...live: HTMLElement[]): Pick<Features, 'root' | 'first'> => {
    const long = part('plus', 'macro', compass(), ...(hosts.horizon ? [horizonSection(hosts.horizon)] : [])), now = part('plus', 'live', ...demo, ...live);
    return { root: macro ? [long, now] : [now, long], first: macro ? COMPASS_SECTION : live[0]!.getAttribute('aria-labelledby')! };
  };
  if (phone && tiers) return { hosts, setFirst, ...parted(
    section(PHONE_TITLE, t('Trader groups side by side'), [el('p', { textContent: t('Everyone, the +PnL and the −PnL traders beside each other on the Liq tab, two or all three. Each group on its own stays free.') }), el('p', { textContent: t('On the Liquidations map, Compare colours every level by the group that holds more of it: the +PnL traders, the −PnL traders, or mixed.') })], hosts.groups),
    section('px-f-history', t('The whole history'), [since], hosts.history), trades(),
    section('px-f-positions', t('PnL positions'), [el('p', { textContent: t('On a computer: where traders in profit and traders at a loss opened their BTC positions, drawn on the chart.') })], null),
    section('px-f-heal', t('Self-healing local history'), [el('p', { textContent: t('On a computer: your local copy automatically fills missed BTC hours from the last 48 hours straight into its local database.') })], null)) };
  const cohorts = (): HTMLElement => el('p', { textContent: t('+PnL traders: the wallets in HyperTracker\'s four cohorts with a positive all-time perp profit.') });
  return { hosts, setFirst,
    ...(hosts.layers === null ? parted(
      section('px-f-history', t('The whole history'), [since, el('p', { textContent: t('Views wider than 120 days, read as four-hour rows, are part of Plus too.') })], hosts.history),
      section('px-f-groups', t('Trader groups side by side'), [el('p', { textContent: t('Two trader groups beside each other in the liquidation column, or all three: Everyone beside the +PnL traders, or the +PnL traders beside the −PnL traders. Each group on its own stays free.') }),
        el('p', { textContent: t('On the Liquidations map, Compare colours every level by the group that holds more of it: the +PnL traders, the −PnL traders, or mixed.') }),
        cohorts()], hosts.groups),
      section('px-f-positions', t('PnL positions'), [el('p', { textContent: t('On a computer, the chart shows the BTC positions of traders in profit or at a loss, at entry price and opening time: each dot is a position still open when its day ended. Under the chart, their new positions, per 6 hours. All as of the recorded snapshots.') })], hosts.positions ?? host()),
      trades(),
      section('px-f-heal', t('Self-healing local history'), [
        el('p', { textContent: t('Shut down or sleep your PC while running your own local copy and your local recording leaves a gap. With Plus, the local recorder automatically fills missed BTC hours from the last 48 hours straight into its local database.') }),
        el('p', { textContent: t('Heatmap depth, Liquidity Tracker, CVD flow, footprint, large trades and liquidations fill in seamlessly — keeping reloads instant and local AI queries continuous.') }),
      ], hosts.heal ?? host()),
    ) : { first: 'px-f-history', root: [...demo,
      section('px-f-history', t('The whole history'), [since], hosts.history),
      section('px-f-layers', t('Stops and take profits'), [el('p', { textContent: t('Two more layers, each with its own switch. Take profits stay out of the curve.') })], hosts.layers),
      section('px-f-groups', t('Trader groups'), [el('p', { textContent: t('Choose whose positions the levels count: all traders, or only the +PnL traders.') }), cohorts()], hosts.groups),
    ] }),
  };
}

/**
 * What stays free, and why Plus exists: the map and the tools, everyone's live liquidations and the free days; open source; no account; cancel
 * anytime. Under the tiers everything Plus does not add, by name; the map needs no account (Plus is a Patreon membership), and a membership
 * is cancelled on Patreon.
 */
export function trust(): HTMLElement {
  const id = 'px-trust-title', tiers = plusTiers();
  const s = el('section', { class: 'px-trust' },
    el('h2', { class: 'vh', id, textContent: t('What stays the same') }),
    el('p', { class: 'px-trust-lead' }, el('span', { class: 'px-check', ariaHidden: 'true' }), el('span', { textContent: tiers
      ? t('Everything else stays free: the map and its tools, the Macro view with its Compass, the live levels with stops and take profits, each trader group on its own, and today and the previous {n} UTC days of BTC liquidation-level history.', { n: FREE_DAYS })
      : t('The map, the tools, everyone\'s live liquidations and the last {n} days stay free.', { n: FREE_DAYS }) })),
    el('ul', { class: 'px-trust-list' },
      el('li', {}, el('a', { href: SOURCE, target: '_blank', rel: 'noopener', textContent: t('Open source') })),
      el('li', { textContent: tiers ? t('The map needs no account') : t('No account') }),
      el('li', { textContent: tiers ? t('Cancel anytime on Patreon') : t('Cancel anytime') })),
    el('p', { class: 'px-trust-fine', textContent: t('Plus pays for the servers that record and serve this history.') }));
  s.setAttribute('aria-labelledby', id);
  return s;
}

/** The site's terms, privacy and refunds pages, in a tab of their own. */
export function legal(): HTMLElement {
  const link = (href: string, text: string): HTMLAnchorElement => el('a', { href, target: '_blank', rel: 'noopener', textContent: text });
  return el('p', { class: 'px-legal' }, link(SITE_LEGAL.terms, t('Terms')), ' · ', link(SITE_LEGAL.privacy, t('Privacy')), ' · ', link(SITE_LEGAL.refunds, t('Refunds')));
}
