import { el } from '../dom.ts';
import { compactBar } from '../device.ts';
import { t } from '../i18n.ts';
import { setTip } from '../tip.ts';
import { FREE_DAYS, plusPlaced, plusTiers } from './config.ts';
import { PLUS_NAME, PRO_KEY } from './name.ts';
import { pressPlus } from './panel.ts';
import { plus } from './pass.ts';
import { plusLit, proLit } from './tiers.ts';

/**
 * The Plus key of a top bar. The page has two bars, the live view's (toolbar.ts) and the Macro view's (macro/bar.ts), and each has one of these: the
 * same word, tip and press, and one look, which follows the membership on every key there is, seen or not. While a pass of the plan above Plus is in
 * force the word is that plan's.
 */
const keys: HTMLButtonElement[] = [];

const aboutPlus = (): string => plusTiers() ? t('Plus, through Patreon: trader groups side by side in the liquidation column, BTC liquidation-level history from before today and the previous {n} UTC days, and the PnL positions on the chart. Everything else stays free.', { n: FREE_DAYS }) : t('Plus: the liquidation levels\' whole history, the liquidations of HyperTracker\'s +PnL traders, and stop and take-profit levels, for a monthly price that pays for the servers behind this page. Everything else stays free.');
/** A Plus key for a bar. It opens what Plus is, and the way to it, on a click only. */
export function plusKey(): HTMLButtonElement {
  const key = el('button', { type: 'button', class: 'plus-btn', textContent: PLUS_NAME, tip: aboutPlus(), onclick: () => { pressPlus(key); } });
  if (!keys.length) plus().subscribe(lightPlus);
  keys.push(key); lightPlus(); return key;
}

/** The keys as the plan has them (`data-tier`; styles.css draws what each looks like, mobile.css the compact bar's own size). */
function lightPlus(): void {
  const on = plusLit(), m = plus(), pro = proLit(), word = pro ? PRO_KEY : PLUS_NAME;
  for (const key of keys) {
    if (key.textContent !== word) { key.textContent = word; setTip(key, pro ? t('Pro is on in this browser.') : aboutPlus()); }
    key.classList.toggle('on', on); key.dataset.tier = pro ? 'pro' : on ? 'plus' : 'none';
    key.dataset.light = on ? 'on' : m.state === 'checking' && !m.unverified ? 'checking' : 'off';
  }
}

/**
 * A light round the phone bar's Plus key (asked for on 2026-12-07: "a circling light ... around the border of the plus button"): two laps a visit, a
 * little after the page has opened, for a visitor alone, and never again in this tab; then the key rests in its accent edge (mobile.css). A
 * light that went on circling would read as something loading. None with reduced motion, or in a tab out of sight. It runs on the bar of the view
 * that shows: the other one's is `inert`.
 */
export function greetPlus(): void {
  const lap = 'lmf.plus.lap', key = keys.find(k => k.getClientRects().length > 0 && !k.closest('[inert]'));
  if (!key || !plusPlaced() || !plusTiers() || !compactBar() || plusLit() || key.dataset.light !== 'off' || document.querySelector('dialog[open]') !== null || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  try { if (sessionStorage.getItem(lap)) return; sessionStorage.setItem(lap, '1'); } catch { /* no storage: a lap this time */ }
  const ns = 'http://www.w3.org/2000/svg', ring = document.createElementNS(ns, 'svg'), edge = document.createElementNS(ns, 'rect');
  ring.classList.add('plus-lap'); ring.setAttribute('aria-hidden', 'true'); edge.setAttribute('pathLength', '100');
  ring.append(edge); key.append(ring);
  edge.addEventListener('animationend', () => ring.remove());
}
