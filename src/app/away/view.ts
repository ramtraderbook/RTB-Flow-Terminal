import { el } from '../dom.ts';
import { clock } from '../format.ts';
import { t } from '../i18n.ts';
import { homeScreenSteps } from '../install.ts';
import { button, heading, note } from '../ui.ts';
import type { AwayKind } from './api.ts';
import { away, type Away, type Place } from './away.ts';
import { device, webBrowser, type Can, type Device } from './browser.ts';
import { drawn } from './drawn.ts';
import { qrPicture } from './qr.ts';
import { cannotWords, chatWords, closedWords, deviceName, deviceWords, homeWords, kindWords, openWords, otherWords, othersWords, problemWords, sinceWords, tripWords } from './words.ts';

/**
 * The switches of the messages that come while the page is closed. In an instrument's own panel (`awayBlock`): this browser and the member's Telegram, each
 * with a switch, and under it what is happening there: the browser's question, the link to scan, the way of the example. In the Notify panel (`awayTable`): the
 * same switches as a table of what comes and where, with the member's other browsers. Nobody sees any of it for whom the server has no such thing.
 */
export interface Shown { readonly model: Away; readonly device: Device; readonly can: Can }
const shown = (): Shown => ({ model: away(), device: device(), can: webBrowser.can() });
/** An iPhone and an iPad are led to Telegram first, where it takes two presses; anything else to itself. */
const order = (d: Device): readonly Place[] => d === 'iPhone' || d === 'iPad' ? ['telegram', 'browser'] : ['browser', 'telegram'];
const placeName = (place: Place, d: Device): string => place === 'telegram' ? t('Telegram') : deviceName(d);
const offered = (s: Shown, place: Place): boolean => place === 'browser' || s.model.state?.bot != null || s.model.way('telegram') !== null;

/** The heading of what comes with the page closed, or only while it is open, with where it comes from drawn: a page that is gone and a phone that has it all the same; a page that has it in itself. */
function whence(closed: boolean): HTMLElement {
  const page = drawn('path', { class: closed ? 'aw-gone' : '', d: 'M1 2.6A1.6 1.6 0 0 1 2.6 1h13.8A1.6 1.6 0 0 1 18 2.6v8.8a1.6 1.6 0 0 1-1.6 1.6H2.6A1.6 1.6 0 0 1 1 11.4zM1 4.4h17' }), lamp = drawn('circle', { class: 'aw-lit', cx: closed ? 36 : 9.5, cy: closed ? 7 : 8.7, r: 2 });
  const drawing = drawn('svg', { viewBox: `0 0 ${closed ? 42 : 19} 14`, 'aria-hidden': 'true' }, page, ...(closed ? [drawn('path', { d: 'M21.5 7h6.4M25.7 4.8 27.9 7l-2.2 2.2M33.4.8h5.2A1.4 1.4 0 0 1 40 2.2v9.6a1.4 1.4 0 0 1-1.4 1.4h-5.2a1.4 1.4 0 0 1-1.4-1.4V2.2A1.4 1.4 0 0 1 33.4.8z' })] : []), lamp);
  const root = heading(closed ? closedWords() : openWords()); root.classList.add('aw-whence'); root.prepend(drawing); return root;
}

/** Keeps `root` as the model is, for as long as it is on the page. */
function follow(model: Away, root: HTMLElement, sync: () => void): void {
  const born = performance.now(), end = model.tell(() => { if (!root.isConnected && performance.now() - born > 1_000) end(); else sync(); }); sync(); void model.look();
}
/** Writes into `root` again only when what it says has changed, so that a pressed key keeps the focus and a picture its place. */
function written(root: HTMLElement): (key: unknown, build: () => readonly (Node | null)[]) => void {
  let was = ''; return (key, build) => { const now = JSON.stringify(key); if (now === was) return; was = now; root.replaceChildren(...build().filter(node => node !== null)); };
}

/** A switch that shows what is, not what was pressed; half way over while something is still to happen, which `sync` answers. A press then ends it. */
function placeSwitch({ model }: Shown, place: Place, kind: AwayKind, name: string): { root: HTMLElement; sync: () => boolean } {
  const box = el('input', { type: 'checkbox', ariaLabel: name }), root = el('span', { class: 'switch' }, box, el('i'));
  const sync = (): boolean => { const { step } = model.doing(place), waits = step !== null && step.at !== 'late' && step.kind === kind; box.checked = model.comes(place, kind); box.disabled = model.state === null; root.classList.toggle('waits', waits); if (waits) box.setAttribute('aria-busy', 'true'); else box.removeAttribute('aria-busy'); return waits; };
  box.onchange = () => { void model.turn(place, kind, box.checked); sync(); }; box.dataset.focus = `away|${place}|${kind}`;
  return { root, sync };
}

/** What is happening at a place, for these kinds: one thing at a time. */
function happening(s: Shown, place: Place, kinds: readonly AwayKind[]): { root: HTMLElement; sync: () => void } {
  const root = el('div', { class: 'aw-now', ariaLive: 'polite' }), write = written(root), { model } = s, mine = (what: { readonly kind: AwayKind } | null): boolean => what !== null && kinds.includes(what.kind);
  return { root, sync: () => {
    const now = model.doing(place), { step, trip, problem, connected } = now;
    if (mine(step)) write(step, () => [stepOf(s, step!)]);
    // Where nobody answers at all, that is said once, below, with a key to try again.
    else if (mine(problem) && !(problem!.why === 'unreachable' && model.silent)) write(problem, () => [warn(problemWords(problem!.why, s.device))]);
    else if (connected && kinds.includes(connected)) write(connected, () => [note(t('Connected. An example is in your chat.'))]);
    else if (mine(trip)) write([trip!.kind, trip!.from], () => [tripLine()]);
    else if (place === 'browser' && model.lost) write('lost', () => [warn(problemWords('gone', s.device))]);
    else write(null, () => []);
    // The line of the example goes on as it does: the same one, so that its lamps come on and are not drawn anew.
    const line = root.querySelector<HTMLElement>('.aw-trip'); if (!line || !trip) return; line.dataset.at = trip.here !== null || place === 'telegram' && trip.sent !== null ? 'here' : trip.sent !== null ? 'sent' : 'left'; line.querySelector('span')!.textContent = tripWords(trip, place);
    if (trip.here !== null && root.childElementCount === 1) root.append(note(t('Didn’t see or hear it? Your device may be holding it back. Check “Do not disturb”.')));
  } };
}
const warn = (text: string): HTMLElement => el('p', { class: 'panel-note notify-warn', textContent: text });
/** The way of an example: a lamp where it left, one where it arrives, each lit when that has happened. */
const tripLine = (): HTMLElement => el('div', { class: 'aw-trip' }, el('i'), el('b'), el('i'), el('span'));
function stepOf({ model, device: d }: Shown, step: NonNullable<ReturnType<Away['doing']>['step']>): HTMLElement {
  if (step.at === 'ask') return note(t('Your browser is asking for permission. Choose Allow.')); if (step.at === 'make' || step.at === 'link') return note(t('Connecting…')); if (step.at === 'slow') return note(t('Connecting… This can take a minute the first time.'));
  if (step.at === 'late') return el('div', { class: 'aw-line' }, warn(t('The link has expired.')), button(t('New link'), () => { void model.turn('telegram', step.kind, true); }));
  const open = (text: string): HTMLElement => el('a', { class: 'aw-open', href: step.link, target: '_blank', rel: 'noopener', textContent: text }), until = t('The link works until {time}.', { time: clock(step.until) });
  const how = d === 'computer' ? el('div', { class: 'aw-scan' }, qrPicture(step.link), el('div', {}, el('p', { textContent: t('Point your phone camera at this code, then tap Start in Telegram.') }), open(t('Or open Telegram here')), el('span', { class: 'aw-until', textContent: until })))
    : el('div', { class: 'aw-go' }, open(t('Open Telegram')), note(`${t('Tap Start there, then come back.')} ${until}`));
  return el('div', { class: 'aw-connect' }, how, note(t('Only the chat ID is kept, encrypted, not your name or phone number. Send /stop in Telegram to switch messages off.')));
}

/** The way to the Home Screen, for an iPhone or iPad: its steps unfold under the key. */
function homeSteps(): { key: HTMLButtonElement; steps: HTMLElement } {
  const steps = homeScreenSteps(t('Leave “Open as Web App” on if it is there, and tap Add.'), t('Open the page from its new icon, log in again and switch messages on in this same place.')), key = button('', () => { show(steps.hidden); });
  const show = (open: boolean): void => { steps.hidden = !open; key.textContent = open ? t('Hide') : t('Show how'); key.setAttribute('aria-expanded', String(open)); }; steps.classList.add('aw-steps'); show(false); return { key, steps };
}

/** One place in an instrument's panel: its name, what it is or since when it is on, its switch, and what is happening there. */
interface Row { readonly place: Place; readonly root: HTMLElement; readonly sync: () => void }
function placeRow(s: Shown, place: Place, kind: AwayKind): Row {
  const { model } = s, name = placeName(place, s.device), desc = el('span', { class: 'desc' }), what = el('span', { class: 'label' }, el('span', { class: 'name', textContent: name }), desc);
  if (place === 'browser' && s.can !== 'yes') {
    if (s.can === 'no') { desc.textContent = cannotWords(); return { place, root: el('div', { class: 'field' }, what), sync: () => {} }; }
    desc.textContent = homeWords(); const { key, steps } = homeSteps(); return { place, root: el('div', {}, el('div', { class: 'field' }, what, key), steps), sync: () => {} };
  }
  const turn = placeSwitch(s, place, kind, name), now = happening(s, place, [kind]), row = el('label', { class: 'field' }, what, turn.root), root = el('div', {}, row, now.root);
  return { place, root, sync: () => {
    const way = model.way(place), { connected } = model.doing(place), half = turn.sync(); root.hidden = !offered(s, place); now.sync();
    desc.textContent = half ? t('Not finished yet.') : way && model.comes(place, kind) ? sinceWords(way, connected ? [] : [kind]) : place === 'telegram' ? chatWords() : deviceWords(s.device);
  } };
}

/** The example that comes when the person has left: only that shows what is promised. */
function farewell({ model, device: d }: Shown, kindOf: () => AwayKind | null): { root: HTMLElement; sync: () => void } {
  const root = el('div', { class: 'aw-line aw-try' }), write = written(root);
  return { root, sync: () => {
    const kind = kindOf(), { armed } = model; if (kind === null) { write(null, () => []); return; }
    if (armed?.kind === kind) write(armed, () => [note(d === 'computer' && model.comes('browser', kind) ? t('Close the page now, but leave the browser running: an example arrives in a few seconds. If you stay, it comes after ten seconds.') : t('Close or leave the page now, and an example arrives in a few seconds. If you stay, it comes after ten seconds.')), button(t('Cancel'), () => { model.disarm(); })]);
    else write(kind, () => [button(t('Try it with the page closed'), () => { model.arm(kind); })]);
  } };
}
/** Whether the server could be asked, and whether it looks as often as it should: the kinds are looked for every few seconds and once a day. */
const LATE_MS: Readonly<Record<AwayKind, number>> = { argus: 5 * 60_000, compass: 27 * 3_600_000 };
function trouble({ model }: Shown, kinds: () => readonly AwayKind[]): { root: HTMLElement; sync: () => void } {
  const root = el('div', { class: 'aw-line' }), write = written(root);
  return { root, sync: () => {
    if (model.silent) { write('silent', () => [warn(t('Could not reach it: check the connection.')), button(t('Try again'), () => { void model.look(true); })]); return; }
    const { state } = model, now = Date.now() + (state?.skew ?? 0), late = state ? kinds().map(kind => ({ at: state.looked[kind] ?? null, kind })).find(l => l.at !== null && now - l.at > LATE_MS[l.kind]) : undefined;
    write(late?.at ?? null, () => late ? [warn(t('The server last checked at {time}. Messages may arrive late.', { time: clock(late.at!, true) }))] : []);
  } };
}
const visible = (model: Away, kind: AwayKind): boolean => model.state ? model.may(kind) : model.there;

/**
 * The switches of one kind, in its instrument's panel. `lead`: what stands above them, made once there is something to switch. `follows`: what comes after it
 * in the panel is the notice of the open page, and is named so.
 */
export function awayBlock(kind: AwayKind, title: string, { lead, follows = false }: { readonly lead?: () => readonly HTMLElement[]; readonly follows?: boolean } = {}, s = shown()): HTMLElement {
  const { model } = s, root = el('div', { class: 'away', hidden: true }), rows = order(s.device).map(place => placeRow(s, place, kind)), others = el('p', { class: 'panel-note' });
  const on = (): AwayKind | null => model.comes('browser', kind) || model.comes('telegram', kind) ? kind : null, test = farewell(s, on), late = trouble(s, () => on() ? [kind] : []); let built = false;
  follow(model, root, () => {
    root.hidden = !visible(model, kind); if (root.hidden) return; if (!built) { built = true; root.append(heading(title), ...(lead?.() ?? []), whence(true), ...rows.map(r => r.root), others, late.root, ...(follows ? [whence(false)] : [])); }
    // The trial stands under the place it is a trial of: the last one that is on.
    const tried = rows.filter(r => model.comes(r.place, kind)).at(-1)?.root; if (tried && test.root.parentElement !== tried) tried.append(test.root);
    for (const part of [...rows, test, late]) part.sync(); const n = model.others.filter(way => way.kinds.includes(kind)).length; others.hidden = n === 0; others.textContent = n ? othersWords(n) : '';
  });
  return root;
}

/** All of it at once, for the Notify panel: a row for each kind, a column for each place, the places themselves below, and the name of what follows there. */
export function awayTable(s = shown()): HTMLElement {
  const { model } = s, root = el('div', { class: 'away', hidden: true }), write = written(root); let parts: { sync: () => unknown }[] = [];
  follow(model, root, () => {
    const may = model.state?.may ?? []; root.hidden = !may.length; if (root.hidden) return; const places = order(s.device).filter(place => offered(s, place) && (place === 'telegram' || s.can === 'yes'));
    write([may, places], () => {
      const cells = may.map(kind => places.map(place => placeSwitch(s, place, kind, `${kindWords(kind)}: ${placeName(place, s.device)}`))), grid = el('div', { class: 'keylevel-grid aw-grid' }, el('span', { class: 'head' }), ...places.map(place => el('span', { class: 'head', textContent: placeName(place, s.device) })), ...may.flatMap((kind, i) => [el('span', { class: 'what', textContent: kindWords(kind) }), ...cells[i]!.map(c => el('label', {}, c.root))]));
      grid.style.gridTemplateColumns = `minmax(0, 1fr) repeat(${places.length}, minmax(64px, max-content))`;
      const now = places.map(place => happening(s, place, may)), list = el('div', { class: 'aw-places' }), listed = written(list), on = (): AwayKind | null => may.find(kind => model.comes('browser', kind) || model.comes('telegram', kind)) ?? null, test = farewell(s, on), late = trouble(s, () => may.filter(kind => model.comes('browser', kind) || model.comes('telegram', kind))), home = s.can === 'home' ? homeSteps() : null;
      parts = [...cells.flat(), ...now, test, late, { sync: () => {
        const here = places.flatMap(place => { const way = model.way(place); return way ? [{ way, name: placeName(place, s.device) }] : []; }); listed([here, model.others, places.map(place => model.doing(place).connected)], () => [...here.map(({ way, name }) => el('p', { class: 'panel-note', textContent: `${name}: ${sinceWords(way, model.doing(way.place).connected ? [] : way.kinds)}` })), ...model.others.map(way => el('div', { class: 'aw-line' }, note(`${otherWords(way)}: ${way.kinds.map(kindWords).join(', ')}`), button(t('Remove'), () => { void model.remove(way.id); })))]);
      } }];
      return [whence(true), grid, ...now.map(n => n.root), list, ...(home ? [el('div', { class: 'aw-line' }, note(`${deviceName(s.device)}: ${homeWords()}`), home.key), home.steps] : []), test.root, late.root, whence(false)];
    });
    for (const part of parts) part.sync();
  });
  return root;
}
