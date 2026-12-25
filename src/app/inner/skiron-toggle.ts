import { el } from '../dom.ts';
import { explain, type Explanation } from '../help.ts';
import { t } from '../i18n.ts';
import { lazy } from '../lazy.ts';
import { switchRow, togglePanel, type Panel } from '../ui.ts';
import { SKIRON } from './skiron-chart.ts';

/**
 * Skiron's split button in the Plus deck, its lamp lit while the block of the next hour shows, and the panel its key and the legend's "?" open: the
 * switch, then what the map says, a figure that shows it, how to read it and what it never says.
 */
/** What it is, in one sentence: the button's tooltip and the panel's lead. */
export const skironTip = (): string => t('Where forced buying and forced selling would land in the next 60 minutes, if any happen. A map of shares by price, updated every minute.');

/** The moving figure, the Guide's own (play, pause, scrub; at its end with reduced motion), loaded with the Guide's words as the panel opens. */
function figure(): HTMLElement {
  const slot = el('div', { class: 'help-guide-fig skiron-fig' });
  void lazy(() => import('../guide/guide.ts')).then(async m => {
    if (!m) { slot.remove(); return; }
    const made = await m.guideFigure('skiron'); slot.append(made.root);
    const gone = new IntersectionObserver(() => { if (!slot.isConnected) { made.dispose(); gone.disconnect(); } });
    gone.observe(slot);
  });
  return slot;
}
const topic = (): Explanation => ({
  title: SKIRON, tip: skironTip(), body: [], guide: 'skiron',
  sections: [
    { id: 'says', title: t('What the block shows'), figure, text: [
      t('Each bar covers a quarter of a per cent in price, and steps are joined when zoomed out. The longer a bar, the larger the share of forced trades that would land there.'),
      t('Forced buying (short positions being closed) sits next to the price axis. Forced selling (long positions being closed) sits to its left. The two shares at the top and bottom add up to 100 %.')] },
    { id: 'read', title: t('How to read it'), text: [
      t('Look for a price where a bar stands out, and check which side it is on. Then watch whether the price reaches it: that is where a move would close positions by force.'),
      t('With Skiron as the heatmap, the maps saved at the start of each past hour sit behind the candles, with the liquidations that followed on top. Point at a step to compare the two.')] },
    { id: 'never', title: t('What it never says'), text: [
      t('Whether liquidations happen at all, how large they would be, or where the price goes. In many hours few or none happen, and the map simply expires.')] },
  ],
});

export interface SkironToggle { readonly root: HTMLElement; open(from: HTMLElement): void; sync(): void }
/** `shown`: whether the block stands on the chart, by the switch or because the hourly maps are the heat map, which it always goes with (`always`). */
export function createSkironToggle(o: { on: () => boolean; always: () => boolean; set: (on: boolean) => void }): SkironToggle {
  const main = el('button', { type: 'button', class: 'led-btn skiron-btn', textContent: SKIRON });
  const keyLabel = `${t('Settings')}: ${SKIRON}`, key = el('button', { type: 'button', class: 'split-cfg', ariaLabel: keyLabel, tip: keyLabel });
  const root = el('span', { class: 'split skiron-split' }, main, key);
  let panel: Panel | null = null;
  const always = (): string => t('Shown with Skiron\'s hourly maps: the next-hour block is included with them.');
  const build = (_tools: HTMLElement, body: HTMLElement): void => {
    const row = switchRow(t('Show the next hour'), o.always() ? always() : t('The block to the right of the newest candle, over any heatmap.'), o.on() || o.always(), on => { o.set(on); });
    row.querySelector('input')!.disabled = o.always();
    body.append(row); explain(body, topic());
  };
  const open = (from: HTMLElement): void => { panel = togglePanel(from, { title: SKIRON, width: 360, align: 'left', onClose: () => { panel = null; } }, build); };
  main.onclick = () => { if (!o.always()) o.set(!o.on()); };
  key.onclick = () => { open(key); };
  const sync = (): void => {
    const lit = o.on() || o.always(), state = lit ? 'on' : 'off';
    if (main.dataset.state !== state) main.dataset.state = state;
    main.setAttribute('aria-pressed', String(lit)); main.setAttribute('aria-disabled', String(o.always()));
    main.dataset.tip = o.always() ? always() : skironTip();
    const box = panel?.body.querySelector<HTMLInputElement>('.field input'); if (box) { box.checked = lit; box.disabled = o.always(); }
  };
  sync();
  return { root, open, sync };
}
