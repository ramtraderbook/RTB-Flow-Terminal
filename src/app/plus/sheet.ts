/**
 * The presentation of Plus in the app (the prototype Karl approved, 2026-11-19): a sheet over the page, 880 px wide at most and 90 % of the
 * window's height, the whole screen on a phone. It holds the hero, the demo (the levels control on the demo's own store, never the page's
 * settings), the three feature sections, the access card (a key, or once Plus is on sale the subscription on the site's Plus page; under the
 * tiers the offer, the link to join on Patreon and Patreon's login, `patreon.ts`) and what stays free. Fetched only when it first opens, with its styles and the demo
 * (plus/sheet-entry.ts). A modal dialog: the page behind it can
 * be neither reached nor read, the keyboard stays inside, Escape and Close give the focus back to what opened it (or, where that is gone,
 * to the toolbar's Plus button). It is a native `<dialog>` shown open, the page's own sign of a dialog on top (`dialog[open]`): the sheets,
 * panels and shortcuts under it leave Escape and their keys to it (Sol, review 2026-11-19: Escape closed the phone's Settings under it too).
 * On a phone under the tiers (Karl, 2026-12-07: "a lot of love into ... the pop-up design and everything related to how plus will look on
 * mobile") it is shorter, pictures with a sentence each and no demo to work. Under the tiers the access card is the sheet's foot, always in
 * sight, on a desktop too (Karl, 2026-12-07: "everything should be as straightforward as possible"): the price, one button, and a member's
 * quiet login; or that Plus is on. A key that does not open Plus (a gift key, an ended one) is removed there.
 * Under the tiers its head is a switch between Plus and Pro (Karl, 2026-12-24): each side has its own hero, sections, price and place in its scroll.
 */
import { el } from '../dom.ts';
import { makeDraggable } from '../drag.ts';
import { t } from '../i18n.ts';
import { isPhone } from '../device.ts';
import { lazy } from '../lazy.ts';
import { historyUrls, readIndex } from '../liq-history.ts';
import { liqLevelsUrl } from '../liq-url.ts';
import { sheetKey } from './modal.ts';
import { HORIZON_SECTION, PRO_ENT, PRO_SECTIONS, horizonInPlus, plusOnSale, plusTiers } from './config.ts';
import { PLUS_NAME } from './name.ts';
import { entOf, plus, type Plus } from './pass.ts';
import { cannotHere, keyEntry, onText, plusDate, type KeyEntry } from './key.ts';
import { onPatreon, patreonBox, patreonNow, patreonStanding } from './patreon.ts';
import { SITE_PLUS, availability, features, hero, joinLink, legal, monthly, patreonOffer, proFeatures, proHero, sideSwitch, trust, type ProFeatures, type Side } from './present.ts';

/** The sheet open now, and how to close it. */
let open: { close(restore: boolean): void } | null = null;
/** Whether the presentation sheet is open. */
export const sheetOpen = (): boolean => open !== null;
/** Close it (Escape and Close give the focus back; anything else that closes it need not). */
export const closeSheet = (restore = false): void => { open?.close(restore); };

/** The first recorded snapshot, once read (the public history index), for the history section's date. */
let first: number | null | undefined;

/**
 * Where a demo goes: the sheet calls `mount` once its opening has started (the demo builds its numbers when it mounts), with the card that
 * hosts it and the three feature pictures' hosts; it returns what stops it. Set by plus/sheet-entry.ts (tests give their own).
 */
export interface DemoMount { (stage: HTMLElement | null, visuals: { history: HTMLElement; layers: HTMLElement | null; groups: HTMLElement; positions?: HTMLElement | null; trades?: HTMLElement | null; compass?: HTMLElement | null; horizon?: HTMLElement | null; heal?: HTMLElement | null }): { destroy(): void } }
let mountDemo: DemoMount | null = null, mountProSide: ProMount | null = null;
/** The same for Pro's pictures, called when its side is first shown. */
export interface ProMount { (hosts: ProFeatures['hosts']): { destroy(): void } }
/** The demo's module gives the sheet its mounts (tests give their own). */
export function demoWith(mount: DemoMount | null, pro: ProMount | null = null): void { mountDemo = mount; mountProSide = pro; }
/** Whether a section is one of Pro's: the sheet asked for at it opens on that side. */
const proSection = (id: string | undefined): boolean => id !== undefined && ((Object.values(PRO_SECTIONS) as string[]).includes(id) || (id === HORIZON_SECTION && !horizonInPlus()));

/**
 * Where the keyboard goes when the sheet closes: what opened it, while it is still on the page and shown; else the toolbar's Plus button,
 * else a phone's Settings key (a lock that went away meanwhile, a Settings sheet closed under it). Null where none is shown.
 */
export function focusBack(opener: HTMLElement): HTMLElement | null {
  const shown = (x: HTMLElement | null): x is HTMLElement => !!x && x.isConnected && !x.hidden && x.getClientRects().length > 0;
  return [opener, document.querySelector<HTMLElement>('.toolbar .plus-btn'), document.querySelector<HTMLElement>('.toolbar .more-btn')].find(shown) ?? null;
}

/** Open the presentation sheet from `opener` (the Plus button, a lock, the pop-up's See what Plus adds): its focus comes back there. `at`: the section it opens at, for a lock whose feature has one. */
export function openSheet(opener: HTMLElement, member: Pick<Plus, 'state' | 'until' | 'subscribe'> & Partial<Pick<Plus, 'pass' | 'why' | 'unverified' | 'unstored' | 'unverifiedWhy' | 'saveFailed' | 'keepAgain' | 'forget' | 'takesKeys'>> = plus(), at?: string): void {
  open?.close(false);
  const close = el('button', { type: 'button', class: 'px-x', ariaLabel: t('Close') }, el('span', { class: 'px-x-mark', ariaHidden: 'true' }), el('span', { class: 'px-x-text', textContent: t('Close') }));
  const onPillText = el('span', { textContent: t('Plus is on in this browser') });
  const onPill = el('span', { class: 'px-pill on', hidden: true }, el('span', { class: 'px-check', ariaHidden: 'true' }), onPillText);
  const cta = el('button', { type: 'button', class: 'px-cta' });
  const foot = plusTiers(), phone = isPhone() && foot, stage = el('section', { class: 'px-stage', ariaLabel: t('Interactive demo') });
  const feats = features(plusDate, phone, phone ? null : stage), titleId = phone ? feats.first : 'px-title';
  if (first !== undefined) feats.setFirst(first);
  const accessTitle = el('h2', { id: 'px-access-title' });
  const access = el('section', { class: foot ? 'px-access px-foot' : 'px-access', id: 'px-access' });
  access.setAttribute('aria-labelledby', accessTitle.id);
  const toPro = el('button', { type: 'button', class: 'px-link', textContent: t('See what Pro adds'), onclick: () => { show('pro'); } });
  const offer = el('div', { class: 'px-trust-fine px-terms' }, el('p', { class: 'px-price', textContent: patreonOffer() }), toPro);
  const plusSide = phone ? [...feats.root, trust(), offer, legal()]
    : [hero(titleId, onPill, cta), ...feats.root, ...(foot ? [] : [access]), trust(), ...(foot ? [offer] : []), legal()];
  // Pro's side, under the tiers alone: made with the sheet, its pictures when it is first shown. The Data window (data/panel.ts), whose samples are anyone's, is not on a phone.
  const samples = (): void => { finish(true); void lazy(() => import('../data/panel.ts')).then(m => m?.openData(focusBack(opener) ?? opener)); };
  const pro = foot ? proFeatures(phone ? null : samples) : null, proOn = el('span', { class: 'px-pill on', hidden: true }, el('span', { class: 'px-check', ariaHidden: 'true' }), el('span', { textContent: t('Pro is on in this browser') }));
  const proTitle = 'px-pro-title', panels = { plus: 'px-side-plus', pro: 'px-side-pro' } as const;
  const sideBox = (id: string, ...inside: HTMLElement[]): HTMLElement => { const box = el('div', { class: 'px-side', id }, ...inside); box.setAttribute('role', 'tabpanel'); box.setAttribute('aria-labelledby', `${id}-key`); return box; };
  const sides = pro ? { plus: sideBox(panels.plus, ...plusSide), pro: sideBox(panels.pro, proHero(proTitle, () => show('plus'), proOn), ...pro.root, legal()) } : null;
  const body = el('div', { class: 'px-body' }, ...(sides ? [sides.plus, sides.pro] : plusSide)), switcher = sides ? sideSwitch(panels, side => show(side)) : null;
  const sheet = el('dialog', { class: phone ? 'px-sheet px-phone' : 'px-sheet', tabIndex: -1 },
    el('div', { class: 'px-head' }, switcher?.root ?? el('span', { class: 'px-brand' }, el('b', { textContent: PLUS_NAME }), el('span', { textContent: 'LiquidityMapperFast' })), close), body, ...(foot ? [access] : []));
  sheet.setAttribute('aria-modal', 'true');
  // One side at a time, each with its own place in the scroll.
  let side: Side = pro && proSection(at) ? 'pro' : 'plus', proPictures: { destroy(): void } | null = null;
  const tops: Record<Side, number> = { plus: 0, pro: 0 };
  const put = (): void => { sheet.setAttribute('aria-labelledby', side === 'pro' ? proTitle : titleId); sheet.dataset.side = side; switcher?.set(side); if (sides) { sides.plus.hidden = side !== 'plus'; sides.pro.hidden = side !== 'pro'; } };
  const show = (to: Side): void => {
    if (to === side || !sides) return; tops[side] = body.scrollTop; side = to; shape = null; put(); drawAccess(); body.scrollTop = tops[to]; proSeen();
  };
  const proSeen = (): void => { if (side === 'pro' && pro && mountProSide && !proPictures && open?.close === finish) proPictures = mountProSide(pro.hosts); };
  const scrim = el('div', { class: 'px-scrim' }), layer = el('div', { class: 'px-layer' }, scrim, sheet);

  // The access card: its shape (Plus on; a key form, with the subscription where Plus is on sale) drawn when it changes, and what it says of
  // the membership (until when, ended when, being checked) every time it changes. The key form stays while the shape does: what is typed in
  // it and a key being checked are kept (Sol, review 2026-11-19: a checking line outlived the check). It is given up when it goes or the sheet closes.
  let form: KeyEntry | null = null, shape: 'on' | 'sale' | 'gift' | 'tiers' | null = null;
  // Whether the membership holds the side shown: Plus's by its standing, Pro's by its level too.
  const levelNow = (): number => { const pass = member.pass?.() ?? null; return pass === null ? 0 : entOf(pass); };
  const dropForm = (): void => { form?.destroy(); form = null; };
  const onLine = el('span', {}), standing = el('div', { class: 'px-standing' }), patreonHost = el('div', { class: 'px-key px-patreon' });
  // Under the tiers, a membership this tab could not store where the storage may take it again: said, with Try again (Sol r3, P2-2).
  const keepRow = el('div', { class: 'px-keep', hidden: true }, el('p', { class: 'px-muted', textContent: t('Plus could not be saved in this browser just now.') }),
    el('button', { type: 'button', class: 'px-subscribe px-keep-again', textContent: t('Try again'), onclick: () => { void member.keepAgain?.(); } }));
  // A key stored here that does not open Plus: Remove, asked first, quiet under the login (the toolbar's pop-up holds a member's own). A tab that
  // takes no keys removes none and says so; a Remove this browser did not store says that too.
  let asking = false, refused = false;
  const removal = (state: string, unstored: boolean): HTMLElement[] => {
    if (state === 'none') {
      asking = refused = false;
      return unstored ? [el('div', { class: 'px-remove said' }, el('p', { role: 'status', textContent: t('Removed in this tab only: this browser still keeps the key.') }),
        ...(member.saveFailed === true ? [el('button', { type: 'button', class: 'px-link', textContent: t('Try again'), onclick: () => { void member.keepAgain?.(); } })] : []))] : [];
    }
    if (!member.forget) return [];
    const press = (text: string, focus: string, run: () => void): HTMLElement => {
      const b = el('button', { type: 'button', class: 'px-link', textContent: text, onclick: run });
      b.dataset.focus = focus;
      return b;
    };
    const ask = (on: boolean, to: string): void => { asking = on; drawAccess(); patreonHost.querySelector<HTMLElement>(`[data-focus="${to}"]`)?.focus({ preventScroll: true }); };
    if (!asking) return [el('div', { class: refused ? 'px-remove said' : 'px-remove' }, ...(refused ? [el('p', { role: 'status', textContent: cannotHere() })] : []),
      press(t('Remove from this browser'), 'px-remove', () => { refused = false; ask(true, 'px-keep-key'); }))];
    return [el('div', { class: 'px-remove said', role: 'group' }, el('p', { textContent: t('Remove this key from this browser? Nothing changes on Patreon.') }),
      press(t('Remove'), 'px-remove-yes', () => {
        if (member.takesKeys === false) { refused = true; ask(false, 'px-remove'); return; }
        asking = false; void member.forget?.(); drawAccess(); patreonHost.querySelector<HTMLElement>('.pt-login')?.focus({ preventScroll: true });
      }), press(t('Keep'), 'px-keep-key', () => ask(false, 'px-remove')))];
  };
  // Under the tiers Plus is on only with a pass of Plus's level (a gift key's reads as none) and the card holds Patreon's login, no key field.
  const drawAccess = (): void => {
    // The membership's state read once a drawing, as before the tiers (Sol r2, P3-10: a second read could reload the storage again).
    const tiers = plusTiers(), state = member.state, now = { state, pass: () => member.pass?.() ?? null, why: member.why ?? '', unverified: member.unverified ?? false, unstored: member.unstored === true, unverifiedWhy: member.unverifiedWhy ?? '' };
    const member0 = tiers && patreonStanding(now) === 'on', proNow = member0 && levelNow() >= PRO_ENT, holds = side === 'pro' ? proNow : member0;
    const stands = tiers ? (holds ? 'on' : 'off') : state, sale = plusOnSale(), want = stands === 'on' ? 'on' : tiers ? 'tiers' : sale ? 'sale' : 'gift';
    onPill.hidden = tiers ? !member0 : stands !== 'on'; proOn.hidden = !proNow; cta.hidden = foot || stands === 'on';
    cta.textContent = sale ? t('Get Plus') : t('Activate a key');
    accessTitle.textContent = side === 'pro' ? (stands === 'on' ? t('Your Pro') : t('Get Pro')) : stands === 'on' ? t('Your Plus') : t('Get Plus');
    if (want !== shape) {
      shape = want;
      if (want === 'on') {
        dropForm(); access.classList.remove('stack');
        access.replaceChildren(accessTitle, el('p', { class: 'px-status ok', role: 'status' }, el('span', { class: 'px-check', ariaHidden: 'true' }), onLine), keepRow);
      } else if (want === 'tiers') {
        // The price and the way to join on Patreon's own page (a new tab, on the visitor's click), and beside it the login for a member.
        dropForm(); access.classList.remove('stack');
        access.replaceChildren(accessTitle, el('div', { class: 'px-buy' }, el('p', { class: 'px-amount', textContent: monthly(side) }), joinLink('px-subscribe')), patreonHost);
      } else {
        form ??= keyEntry();
        if (want === 'sale') {
          access.classList.add('stack');
          access.replaceChildren(el('div', { class: 'px-offer' }, accessTitle, standing, el('p', { class: 'px-price', textContent: availability() }),
            el('a', { class: 'px-subscribe', href: SITE_PLUS, target: '_blank', rel: 'noopener', textContent: t('Subscribe') })),
          el('div', { class: 'px-key' }, el('h3', { textContent: t('Have a key?') }), form.root));
        } else {
          access.classList.remove('stack');
          access.replaceChildren(el('div', { class: 'px-offer' }, accessTitle, standing, el('p', { class: 'px-muted', textContent: t('Gift keys can be activated now. Purchases aren\'t open yet.') })),
            el('div', { class: 'px-key' }, form.root));
        }
      }
    }
    // Under the tiers no date: the Worker's paid end is only the pass's (patreon.ts `patreonView`); and a membership this tab could not store
    // is said to hold in this tab only, as the panel and the Plus page say it (Sol r2, P3-4).
    onLine.textContent = proNow ? (now.unstored ? t('Pro is on in this tab only.') : t('Pro is on in this browser.')) : tiers && now.unstored ? t('Plus is on in this tab only.') : onText(tiers ? null : member.until);
    // The hero's pill in the card's words (Sol r3, P2-2).
    onPillText.textContent = tiers && now.unstored ? t('Plus is on in this tab only.') : t('Plus is on in this browser');
    keepRow.hidden = !(tiers && now.unstored && member.saveFailed === true);
    // Patreon's login, drawn again as the membership or a login changes: the keyboard stays on its button if it was there.
    if (want === 'tiers') {
      // Someone with Plus who looks at Pro is a member already: what they have, and no login asked for again.
      if (member0) { patreonHost.replaceChildren(el('p', { class: 'px-has', role: 'status' }, el('span', { class: 'px-check', ariaHidden: 'true' }), el('span', { textContent: now.unstored ? t('Plus is on in this tab only.') : t('Plus is on in this browser') }))); return; }
      const focused = document.activeElement as HTMLElement | null, had = focused && patreonHost.contains(focused) ? focused.dataset?.focus ?? 'pt-login' : null;
      patreonHost.replaceChildren(el('h3', { textContent: t('Already a member?') }), patreonBox(patreonNow(now)), ...removal(state, now.unstored));
      if (had) (patreonHost.querySelector<HTMLElement>(`[data-focus="${had}"]`) ?? patreonHost.querySelector<HTMLElement>('.pt-login'))?.focus({ preventScroll: true });
      return;
    }
    const said = stands === 'ended' ? (member.until ? t('Plus ended on {date}. Everything free stays.', { date: plusDate(member.until) }) : t('Plus has ended in this browser. Everything free stays.'))
      : stands === 'checking' ? t('Checking Plus with the server…') : '';
    if (standing.textContent !== said) standing.replaceChildren(...(said ? [el('p', { class: 'px-muted', role: 'status', textContent: said })] : []));
  };
  put(); drawAccess();
  const off = member.subscribe(drawAccess), offPatreon = onPatreon(drawAccess);
  cta.addEventListener('click', () => {
    // The body alone is scrolled: scrollIntoView scrolls every ancestor, and the dialog scrolled by it left an empty strip under the body (2026-12-07).
    body.scrollTo({ top: body.scrollTop + access.getBoundingClientRect().top - body.getBoundingClientRect().top - 16, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    const target = access.querySelector<HTMLElement>(plusOnSale() ? '.px-subscribe' : '.key-in');
    if (target) window.setTimeout(() => target.focus({ preventScroll: true }), 400);
  });

  // Modal: the page behind can be neither reached nor read until the sheet closes (only what this sheet made inert is given back).
  const made: HTMLElement[] = [];
  for (const child of [...document.body.children]) if (child instanceof HTMLElement && !child.inert) { child.inert = true; made.push(child); }
  document.body.append(layer);
  sheet.show();
  const html = document.documentElement, overflow = html.style.overflow;
  html.style.overflow = 'hidden';
  requestAnimationFrame(() => layer.classList.add('in'));
  sheet.focus({ preventScroll: true });

  const focusables = (): HTMLElement[] => [...sheet.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])')]
    .filter(x => !x.hidden && !(x as HTMLButtonElement).disabled && x.tabIndex >= 0 && x.getClientRects().length > 0);
  const onKey = (event: KeyboardEvent): void => {
    const list = event.key === 'Tab' ? focusables() : [];
    const act = sheetKey(event.key, event.shiftKey, list.indexOf(document.activeElement as HTMLElement), list.length);
    if (act === 'close') { event.preventDefault(); event.stopPropagation(); finish(true); return; }
    if (act) { event.preventDefault(); list[act.focus]?.focus(); }
  };
  // The demo's numbers build when it mounts: after the opening has started, so the sheet comes at once.
  let demo: { destroy(): void } | null = null;
  const mountTimer = window.setTimeout(() => { if (mountDemo && open?.close === finish) demo = mountDemo(phone ? null : stage, feats.hosts); proSeen(); toSection(); }, 0);
  // The section asked for at the top of the sheet, under the name of its part: once as it opens, and again with the pictures in, which take room above it.
  const toSection = (): void => { const s = at ? sheet.querySelector<HTMLElement>(`#${at}`)?.closest<HTMLElement>('.px-feat') : null; if (s) { const top = s.getBoundingClientRect().top - body.getBoundingClientRect().top - 18 - (s.closest('.px-part')?.querySelector<HTMLElement>('.px-part-head')?.offsetHeight ?? 0); if (top > 60 || body.scrollTop > 0) body.scrollTop += top; } };
  toSection();
  const finish = (restore: boolean): void => {
    if (open?.close !== finish) return;
    open = null;
    window.clearTimeout(mountTimer); demo?.destroy(); demo = null; proPictures?.destroy(); proPictures = null; off(); offPatreon(); dropForm();
    document.removeEventListener('keydown', onKey, true); if (held) window.removeEventListener('resize', onResize);
    sheet.close(); layer.remove(); html.style.overflow = overflow;
    for (const child of made) child.inert = false;
    if (restore) focusBack(opener)?.focus({ preventScroll: true });
  };
  // Dragged by its head as every pop-up is, where it does not fill the screen. The stylesheet centres it with a transform: as it is taken hold of, it
  // is put where it stands without one.
  let held = false;
  const drag = makeDraggable(sheet, {
    grabs: target => {
      if (!target.closest('.px-head') || target.closest('button')) return false;
      if (!held) { held = true; window.addEventListener('resize', onResize); }
      const r = sheet.getBoundingClientRect();
      sheet.style.transition = 'none'; sheet.style.transform = 'none'; sheet.style.left = `${r.left}px`; sheet.style.top = `${r.top}px`;
      return true;
    },
    enabled: () => !phone && window.innerWidth >= 640,
    size: () => ({ width: sheet.offsetWidth, need: sheet.offsetHeight }),
  });
  const onResize = (): void => {
    if (window.innerWidth >= 640 && drag.moved()) { drag.clamp(); return; }
    drag.reset(); sheet.style.transform = sheet.style.transition = '';
  };
  close.addEventListener('click', () => finish(true));
  scrim.addEventListener('click', () => finish(true));
  document.addEventListener('keydown', onKey, true);
  open = { close: finish };

  // When the history began (the public index, as the Plus page reads it): the history section's date.
  if (first === undefined) {
    const urls = historyUrls(liqLevelsUrl());
    if (urls) void fetch(urls.index).then(r => r.ok ? r.json() : null).then((raw: unknown) => {
      first = readIndex(raw)?.first ?? null;
      feats.setFirst(first);
    }).catch(() => { /* the line without a date stands */ });
  }
}
