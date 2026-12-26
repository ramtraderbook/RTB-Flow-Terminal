import type { SurfaceMaterial } from '../../chrome-profile.ts';
import { el, setHidden } from '../../dom.ts';
import { t } from '../../i18n.ts';
import type { StudioPart, StudioPartTell } from '../../look-view.ts';
import { STRIPE_DEFAULT, STRIPE_STYLES, stripeOf, type LookSettings, type LookSnapshot, type StripeStyle } from '../../look.ts';
import { StripeCanvas } from '../argus-stripe.ts';
import { exampleWords } from '../argus-stripe-words.ts';
import type { Face } from './kit.ts';
import { inksOf } from './painter.ts';

/**
 * The stripe's part of the Design Studio (look-view.ts), for the members who have one: every kind of it as it looks, at its true size and with the same made-up
 * words, one under the other. The one pointed at brings its words in as it would on the bar, and the bar itself, left in sight under the Studio, wears it with
 * what it really says. The choice is kept with the rest of the look.
 */
const KIND: Readonly<Record<StripeStyle, { name(): string; says(): string }>> = {
  lamps: { name: () => t('Round lamps'), says: () => t('Lamps behind dark glass. Anomalies scroll in from the right.') },
  ticker: { name: () => t('Exchange ticker'), says: () => t('The whole line lights up in the colour of the leading side. Anomalies scroll in from the right.') },
  flap: { name: () => t('Split-flap board'), says: () => t('As in an old railway station: every letter flips until it is the right one.') },
  tube: { name: () => t('Hi-fi display'), says: () => t('The blue-green light of an old stereo. The letters flash up one after another.') },
  crystal: { name: () => t('LCD'), says: () => t('Dark letters on a pale screen, as on a calculator. Goes well with light themes.') },
  neon: { name: () => t('Neon'), says: () => t('Bent glass tubes that light up word by word.') },
  plain: { name: () => t('Plain text'), says: () => t('No display, just words on the bar. The quietest one.') },
};

export interface StripeHost {
  readonly bar: HTMLElement;
  /** Whether it stands in the bar now; `off`: switched off; `narrow`: the window has no room for it. */
  stands(): 'shown' | 'off' | 'narrow';
  /** The bar's own is of this kind for now, null: of the one that is kept. `plays`: what it says comes in once more. */
  wear(kind: StripeStyle | null, plays: boolean): void;
  ended(then: (() => void) | null): void;
}

export function stripePart(tell: StudioPartTell, host: StripeHost): StudioPart {
  const face: Face = { ...exampleWords(), arrow: 'up', tone: 'news', lamp: true }; let theme = '', look: LookSettings | null = null, material: SurfaceMaterial = 'solid', wore: StripeStyle | null = null, pointed: StripeStyle | null = null;
  // The keys wear the colours the Studio opened with, as all of its own keys do; the small one on the stage those that are tried.
  const readout = el('span', { class: 'ls-anat-val' }), says = el('div', { class: 'ls-waves-desc' }), group = el('div', { class: 'ls-stripes', role: 'group', ariaLabel: t('Argus stripe') });
  let first: { readonly theme: string; readonly look: LookSettings; readonly material: SurfaceMaterial } | null = null;
  const keys = STRIPE_STYLES.map(kind => {
    const shown = new StripeCanvas(kind, k => inksOf(k, first!.theme, first!.look, first!.material)), pic = el('span', { class: kind === 'plain' ? 'ls-stripe-pic bare' : 'ls-stripe-pic' }, shown.canvas), key = el('button', { type: 'button', class: 'ls-stripe', ariaLabel: KIND[kind].name() }, pic); key.dataset.stripe = kind;
    const point = (): void => { if (pointed === kind) return; pointed = kind; shown.replay(); tell.attempt({ stripe: kind }); };
    key.onpointerenter = e => { if (e.pointerType !== 'touch') point(); }; key.onfocus = point; key.onblur = e => { if (!group.contains(e.relatedTarget as Node | null)) leave(); }; key.onclick = () => { if (pointed !== kind) shown.replay(); pointed = kind; tell.choose({ stripe: kind }); };
    group.append(key); return { kind, key, pic, shown };
  });
  const leave = (): void => { if (pointed === null) return; pointed = null; tell.attempt(null); }; group.onpointerleave = leave;
  const section = el('section', { class: 'ls-sec ls-surface-section ls-stripe-part' }, el('div', { class: 'ls-anat-head' }, el('span', { class: 'ls-anat-k', textContent: t('Argus stripe') }), readout), group, says), away = host.stands();
  if (away !== 'shown') section.append(el('div', { class: 'ls-waves-desc', textContent: away === 'off' ? t('The stripe is off. Turn it on in the Argus panel.') : t('This window is too narrow for the stripe.') }));
  const small = new StripeCanvas(STRIPE_DEFAULT, k => inksOf(k, theme, look!, material)), mini = el('span', { class: 'ls-mini-stripe' }, small.canvas);
  // Each is sized where it stands, once it has a place there: its tab may not be the one that opens first.
  const sizes = new ResizeObserver(() => { if (!look) return; for (const { pic, shown } of keys) shown.resize(pic.getBoundingClientRect()); small.resize(mini.getBoundingClientRect()); });
  return {
    section, mini, bar: away === 'shown' ? host.bar : null,
    show(snap: LookSnapshot, surface, chosen) {
      const kind = stripeOf(snap.look), dressed = look !== null && theme === snap.theme && look.design === snap.look.design && look.finish === snap.look.finish && material === surface; theme = snap.theme; look = snap.look; material = surface;
      if (!first) { first = { theme, look, material }; for (const { shown } of keys) shown.show(face, false); small.show(face, false); sizes.observe(group); sizes.observe(mini); }
      if (!dressed) small.recolour(); small.wear(kind); if (kind !== wore) { host.wear(kind, wore !== null); wore = kind; }
      readout.textContent = KIND[kind].name(); readout.dataset.custom = kind === STRIPE_DEFAULT ? '0' : '1'; says.textContent = KIND[kind].says();
      for (const { kind: k, key } of keys) { const staged = stripeOf(chosen) === k; key.classList.toggle('on', kind === k); key.dataset.staged = staged ? '1' : '0'; key.setAttribute('aria-pressed', String(staged)); }
    },
    ended(then) { host.ended(then); },
    close() { host.ended(null); sizes.disconnect(); for (const { shown } of keys) shown.stop(); small.stop(); host.wear(null, false); setHidden(section, true); },
  };
}
