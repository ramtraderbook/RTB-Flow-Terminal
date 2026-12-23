/**
 * What Plus adds, said once for the app's presentation sheet (sheet.ts) and the Plus page (page.ts): the hero, the three feature sections
 * (each with a host for its picture), and the strip of what stays free. Page elements only; the two surfaces place and style them.
 */
import { el } from '../dom.ts';
import { language, t } from '../i18n.ts';
import { FREE_DAYS, PADDLE, PATREON, plusFree, plusOnSale, plusTiers } from './config.ts';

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

/** The price alone, beside the phone sheet's one button. */
export const monthly = (): string => t('{price} a month', { price: money(PATREON.monthlyUsd) });

/** The phone sheet's title: its first section's, the trader groups side by side, which the Liq tab's Plus key asked about (2026-12-07). */
export const PHONE_TITLE = 'px-f-groups';

/** The hero: what Plus is, in a line and a half. `extra` goes in its row of pills and buttons. */
export function hero(titleId: string, ...extra: HTMLElement[]): HTMLElement {
  return el('header', { class: 'px-hero' },
    el('h1', { id: titleId, textContent: t('More context for Hyperliquid BTC') }),
    el('p', { class: 'px-sub', textContent: plusTiers() ? t('The whole BTC liquidation-level history, trader groups side by side, and the PnL positions on the chart.')
      : t('Full liquidation history, stops, take profits and trader groups.') }),
    el('div', { class: 'px-avail' }, el('span', { class: 'px-pill', textContent: availability() }), ...extra));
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
  hosts: { history: HTMLElement; layers: HTMLElement | null; groups: HTMLElement; positions: HTMLElement | null; trades: HTMLElement | null; heal: HTMLElement | null };
  setFirst(first: number | null): void;
}
export function features(day: (time: number) => string, phone = false): Features {
  const host = (): HTMLElement => el('div', { class: 'px-vis' });
  const tiers = plusTiers(), hosts = { history: host(), layers: tiers ? null : host(), groups: host(), positions: tiers && !phone ? host() : null, trades: tiers ? host() : null, heal: tiers && !phone ? host() : null };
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
  const section = (id: string, title: string, words: HTMLElement[], vis: HTMLElement | null): HTMLElement => {
    const s = el('section', { class: vis ? 'px-feat' : 'px-feat px-words' }, el('div', { class: 'px-feat-text' }, el('h2', { id, textContent: title }), ...words), ...(vis ? [vis] : []));
    s.setAttribute('aria-labelledby', id);
    return s;
  };
  // The older trade history on the chart (archive/chart-history.ts), with its animated footprint/volume/orders visual.
  const trades = (): HTMLElement => section('px-f-trades', t('Trade history on the chart'), [el('p', { textContent: t('BTC\'s footprint, flow, large trades and liquidations back to November 2026, from the eleven markets this site records. Without Plus, the last day.') })], hosts.trades);
  if (phone && tiers) return { hosts, setFirst, root: [
    section(PHONE_TITLE, t('Trader groups side by side'), [el('p', { textContent: t('Everyone, the +PnL and the −PnL traders beside each other on the Liq tab, two or all three. Each group on its own stays free.') }), el('p', { textContent: t('On the Liquidations map, Compare colours every level by the group that holds more of it: the +PnL traders, the −PnL traders, or mixed.') })], hosts.groups),
    section('px-f-history', t('The whole history'), [since], hosts.history), trades(),
    section('px-f-positions', t('PnL positions'), [el('p', { textContent: t('On a computer: where traders in profit and traders at a loss opened their BTC positions, drawn on the chart.') })], null),
    section('px-f-heal', t('Self-healing local history'), [el('p', { textContent: t('On a computer: your local copy automatically fills missed BTC hours from the last 48 hours straight into its local database.') })], null)] };
  const cohorts = (): HTMLElement => el('p', { textContent: t('+PnL traders: the wallets in HyperTracker\'s four cohorts with a positive all-time perp profit.') });
  return {
    hosts, setFirst,
    root: hosts.layers === null ? [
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
    ] : [
      section('px-f-history', t('The whole history'), [since], hosts.history),
      section('px-f-layers', t('Stops and take profits'), [el('p', { textContent: t('Two more layers, each with its own switch. Take profits stay out of the curve.') })], hosts.layers),
      section('px-f-groups', t('Trader groups'), [el('p', { textContent: t('Choose whose positions the levels count: all traders, or only the +PnL traders.') }), cohorts()], hosts.groups),
    ],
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
      ? t('Everything else stays free: the map and its tools, the live levels with stops and take profits, each trader group on its own, and today and the previous {n} UTC days of BTC liquidation-level history.', { n: FREE_DAYS })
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
