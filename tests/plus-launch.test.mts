// The launch of the tiers (wave 2, 2026-12-02): what the page says once Plus is $10 a month through Patreon. Free: the live liquidation levels,
// the last 7 UTC days of Depth history, each trader group on its own, stops and take profits, liquidations beside stops, everything else. Plus:
// Depth history older than that, trader groups side by side, and the PnL positions on the chart (named as the Chart deck's button).
// Every surface that says so is the visitor's own to open: nothing here opens by itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PATREON, PRO_ENT, PRO_SECTIONS, HORIZON_SECTION, horizonInPlus, setPlusTiersForTests } from '../src/app/plus/config.ts';
import { availability, joinLink, patreonOffer } from '../src/app/plus/present.ts';
import { closeSheet, openSheet } from '../src/app/plus/sheet.ts';
import { HELP } from '../src/app/help.ts';
import { SECTIONS } from '../src/app/guide/content.ts';
import { FakeElement, FakePage } from './fake-dom.mts';

const read = (file: string): string => fs.readFileSync(file, 'utf8');
/** What Plus adds besides, named as the Chart deck's button names it (positions/toggle.ts): one clause on every launch surface. */
const POSITIONS = 'the PnL positions on the chart';

/** A membership with no Plus (no key), as the presentation reads it. */
const nobody = { state: 'none' as const, until: null, why: '', unverified: false, pass: () => null, subscribe: () => () => {} };

/** `view`: the one on the screen as the sheet is opened. */
function sheet(tiers: boolean, member: object = nobody, at?: string, view: 'live' | 'macro' = 'live'): { page: FakePage; done: () => void } {
  setPlusTiersForTests(tiers);
  const page = new FakePage(), done = page.install(), saved = globalThis.fetch; document.documentElement.dataset.view = view;
  globalThis.fetch = (async () => new Response('null', { status: 404 })) as typeof fetch;
  const opener = new FakeElement('BUTTON'); page.body.append(opener);
  openSheet(opener as unknown as HTMLElement, member as never, at);
  return { page, done: () => { closeSheet(); globalThis.fetch = saved; done(); setPlusTiersForTests(null); } };
}

test('under the tiers the price is Plus\'s through Patreon, with the higher tier that includes it, and the way to join is Patreon\'s own page', () => {
  setPlusTiersForTests(true);
  try {
    assert.equal(availability(), '$10 a month through Patreon');
    assert.equal(patreonOffer(), 'Plus is $10 a month through Patreon. The Pro tier, $100 a month, includes it.');
    assert.equal(PATREON.join, 'https://www.patreon.com/c/KarlNiebuhr/membership');
    const done = new FakePage().install();
    try {
      const a = joinLink('px-subscribe') as unknown as FakeElement;
      assert.equal(a.getAttribute('href'), PATREON.join);
      assert.equal(a.textContent, 'Join on Patreon');
      assert.equal(a.getAttribute('target'), '_blank'); assert.equal(a.getAttribute('rel'), 'noopener');
    } finally { done(); }
  } finally { setPlusTiersForTests(null); }
});

test('the presentation under the tiers: what Plus adds by name, the offer and the join link beside a member\'s login, and what stays free', () => {
  const { page, done } = sheet(true);
  try {
    const body = page.body.querySelector('#px-side-plus')!;
    assert.equal(body.querySelector('.px-sub')!.textContent, `The whole BTC liquidation-level history, trader groups side by side, and ${POSITIONS}.`);
    // What Plus adds: the history (without Plus, the last 7 days), groups side by side, the positions, the trade history, and self-healing local history; stops and take profits are free now.
    const ids = body.querySelectorAll('.px-feat h2').map(h => h.id);
    assert.deepEqual(ids, ['px-f-history', 'px-f-groups', 'px-f-positions', 'px-f-trades', 'px-f-heal', 'px-f-compass', ...(horizonInPlus() ? ['px-f-horizon'] : [])]);
    assert.match(body.querySelector('#px-f-history')!.parentElement!.textContent, /Without Plus, today and the previous 7 UTC days\./);
    assert.match(body.querySelector('#px-f-history')!.parentElement!.textContent, /Views wider than 120 days, read as four-hour rows, are part of Plus too\./);
    assert.match(body.querySelector('#px-f-positions')!.parentElement!.textContent, /On a computer, the chart shows the BTC positions of traders in profit or at a loss, at entry price and opening time: each dot is a position still open when its day ended\. Under the chart, their new positions, per 6 hours\. All as of the recorded snapshots\./);
    assert.equal(body.querySelector('#px-f-groups')!.textContent, 'Trader groups side by side');
    assert.equal(body.querySelector('#px-f-positions')!.textContent, 'PnL positions', 'the section is named as the button');
    assert.ok(!body.textContent.includes('Stops and take profits'), 'no section sells what is free');
    // The access card: the offer and Patreon's page, and beside them a member's login.
    const access = page.body.querySelector('.px-access')!;
    assert.equal(access.querySelector('.px-amount')!.textContent, '$10 a month'); assert.ok(access.classList.contains('px-foot'), 'always in sight');
    assert.equal(body.querySelector('.px-terms .px-price')!.textContent, 'Plus is $10 a month through Patreon. The Pro tier, $100 a month, includes it.');
    const join = access.querySelector('.px-subscribe')!;
    assert.equal(join.textContent, 'Join on Patreon'); assert.equal(join.getAttribute('href'), PATREON.join); assert.equal(join.getAttribute('target'), '_blank');
    assert.equal(access.querySelector('.px-patreon h3')!.textContent, 'Already a member?');
    assert.ok(access.querySelector('.pt-login'), 'the login');
    assert.equal(access.querySelector('.key-in'), null, 'no key field');
    // What stays free: by name, the map needs no account, cancelled on Patreon.
    const trust = body.querySelector('.px-trust')!;
    assert.equal(trust.querySelector('.px-trust-lead')!.textContent, 'Everything else stays free: the map and its tools, the Macro view with its Compass, the live levels with stops and take profits, each trader group on its own, and today and the previous 7 UTC days of BTC liquidation-level history.');
    assert.deepEqual(trust.querySelectorAll('.px-trust-list li').map(li => li.textContent), ['Open source', 'The map needs no account', 'Cancel anytime on Patreon']);
    assert.ok(!/Paddle|free for now/i.test(body.textContent), 'no seller but Patreon, nothing free for now');
  } finally { done(); }
});

test('Plus and Pro are two sides of one sheet under a switch: one side at a time, each with its own sections and price', () => {
  const { page, done } = sheet(true);
  try {
    const plusSide = page.body.querySelector('#px-side-plus')!, proSide = page.body.querySelector('#px-side-pro')!, [plusKey, proKey] = page.body.querySelectorAll('.px-side-key'), box = page.body.querySelector('.px-sides')!;
    assert.deepEqual([plusKey!.textContent, proKey!.textContent], ['Plus$10', 'Pro$100']); assert.equal(box.getAttribute('role'), 'tablist');
    assert.deepEqual([plusSide.hidden, proSide.hidden, plusKey!.getAttribute('aria-selected'), proKey!.getAttribute('aria-selected')], [false, true, 'true', 'false']);
    proKey!.click();
    assert.deepEqual([plusSide.hidden, proSide.hidden, plusKey!.getAttribute('aria-selected'), proKey!.getAttribute('aria-selected')], [true, false, 'false', 'true']);
    // The Live view's order: the next hour first, the year ahead (the Macro view's) last.
    assert.deepEqual(proSide.querySelectorAll('.px-feat h2').map(h => h.id), [PRO_SECTIONS.skiron, PRO_SECTIONS.stripe, PRO_SECTIONS.argus, PRO_SECTIONS.data, HORIZON_SECTION]);
    assert.equal(page.body.querySelector('.px-access .px-amount')!.textContent, '$100 a month'); assert.ok(page.body.querySelector('.pt-login'), 'a member logs in on either side');
    // "Everything in Plus is included" turns it back.
    proSide.querySelector('.px-incl')!.click(); assert.equal(plusSide.hidden, false); assert.equal(page.body.querySelector('.px-access .px-amount')!.textContent, '$10 a month');
  } finally { done(); }
});

test('each side is parted by the view its things are found in: every part under that view\'s name, the view on the screen first, and the demo of the levels in the Live view\'s', () => {
  const parts = (page: FakePage, side: string): string[][] => page.body.querySelector(`#px-side-${side}`)!.querySelectorAll('.px-part').map(p => [p.querySelector('.px-part-head h2')!.textContent, ...p.querySelectorAll('.px-feat h2').map(h => h.id)]);
  const now = ['In the Live view', 'px-f-history', 'px-f-groups', 'px-f-positions', 'px-f-trades', 'px-f-heal'], long = ['In the Macro view', 'px-f-compass', ...(horizonInPlus() ? [HORIZON_SECTION] : [])];
  const hour = ['In the Live view', PRO_SECTIONS.skiron], either = ['In both views', PRO_SECTIONS.stripe, PRO_SECTIONS.argus, PRO_SECTIONS.data], year = horizonInPlus() ? [] : [['In the Macro view', HORIZON_SECTION]];
  for (const view of ['live', 'macro'] as const) {
    const { page, done } = sheet(true, nobody, undefined, view);
    try {
      assert.deepEqual(parts(page, 'plus'), view === 'macro' ? [long, now] : [now, long], view); assert.deepEqual(parts(page, 'pro'), view === 'macro' ? [...year, either, hour] : [hour, either, ...year], view);
      const all = page.body.querySelectorAll('.px-part'), ids = page.body.querySelectorAll('.px-part-head h2').map(h => h.id); assert.equal(new Set(ids).size, ids.length); assert.deepEqual(all.map(p => p.getAttribute('aria-labelledby')), ids);
      for (const h of page.body.querySelectorAll('.px-part .px-feat h2')) assert.equal(h.getAttribute('aria-level'), '3', 'under its part\'s name');
      const demo = page.body.querySelector('.px-stage')!.parentElement!; assert.equal(demo.querySelector('.px-part-head h2')!.textContent, 'In the Live view');
      // Under its part's name no section says again where it is.
      for (const p of all) for (const s of p.querySelectorAll('.px-feat p')) assert.doesNotMatch(s.textContent, /^In the (Live|Macro) view/);
    } finally { done(); }
  }
  // The name stays at the top while its part scrolls by.
  assert.match(read('src/app/plus/present.css'), /\.px-part-head \{ position: sticky; top: 0;/);
});

test('a lock on what Pro adds opens the sheet on that side; a member of Plus is not asked to log in there, one of Pro is told it is on', () => {
  for (const at of [PRO_SECTIONS.skiron, PRO_SECTIONS.stripe, HORIZON_SECTION]) { const { page, done } = sheet(true, nobody, at); try { assert.equal(page.body.querySelector('#px-side-pro')!.hidden, false, at); } finally { done(); } }
  { const { page, done } = sheet(true, nobody, 'px-f-compass'); try { assert.equal(page.body.querySelector('#px-side-pro')!.hidden, true); } finally { done(); } }
  const holds = (ent: number): object => ({ ...nobody, state: 'on', pass: () => `v1.${Buffer.from(JSON.stringify({ sub: 'patreon:4821193:0', exp: Date.now() + 23 * 3600e3, ent })).toString('base64url')}.c2ln` });
  const { page, done } = sheet(true, holds(10), PRO_SECTIONS.skiron);
  try {
    const access = page.body.querySelector('.px-access')!; assert.equal(access.querySelector('.px-amount')!.textContent, '$100 a month'); assert.ok(access.querySelector('.px-subscribe')); assert.equal(access.querySelector('.pt-login'), null); assert.match(access.textContent, /Plus is on in this browser/);
  } finally { done(); }
  const pro = sheet(true, holds(PRO_ENT), PRO_SECTIONS.skiron);
  try { const access = pro.page.body.querySelector('.px-access')!; assert.match(access.textContent, /Pro is on in this browser\./); assert.ok(!access.textContent.includes('Join on Patreon'), 'nothing left to join'); } finally { pro.done(); }
});

test('off the tiers the presentation is as before: its three sections, no Patreon, no offer', () => {
  const { page, done } = sheet(false);
  try {
    const body = page.body;
    assert.deepEqual(body.querySelectorAll('.px-feat h2').map(h => h.id), ['px-f-history', 'px-f-layers', 'px-f-groups']);
    assert.equal(body.querySelector('.px-sub')!.textContent, 'Full liquidation history, stops, take profits and trader groups.');
    assert.ok(!body.textContent.includes('Patreon'));
    assert.deepEqual(body.querySelector('.px-trust')!.querySelectorAll('.px-trust-list li').map(li => li.textContent), ['Open source', 'No account', 'Cancel anytime']);
  } finally { done(); }
});

test('the Plus page under the tiers: the offer, the join link and "Already a member?" over the login; the strip of what stays free and Patreon\'s line in the foot', () => {
  const source = read('src/app/plus/page.ts');
  const section = source.slice(source.indexOf('function tiersSection()'), source.indexOf('function memberSection('));
  assert.match(section, /\.\.\.\(on \? \[\] : \[el\('p', \{ textContent: patreonOffer\(\) \}\), el\('p', \{ class: 'actions' \}, joinLink\('go'\)\), el\('h3', \{ textContent: t\('Already a member\?'\) \}\)\]\)/);
  assert.match(section, /patreonBox\(patreonNow\(member\), \{ id: 'plus-patreon-login' \}\)/);
  assert.match(source, /foot\.append\(\.\.\.\(plusFree\(\) && !plusTiers\(\) \? \[\] : \[trust\(\)\]\),/);
  assert.match(source, /plusTiers\(\) \? t\('Questions about the page: \{email\}\. Patreon takes the payments; a refund is asked for in Patreon\\'s Billing History, and the creator reviews it\.', \{ email: PLUS_CONTACT \}\)/);
  // The sheet scrolls its body alone, never the dialog round it (the empty strip of 2026-12-07).
  assert.doesNotMatch(read('src/app/plus/sheet.ts'), /\.scrollIntoView\(/); assert.match(read('src/app/plus/sheet.css'), /\.px-body \{ position: relative;/);
});

test('the About panel: the map needs no account, and Plus is a Patreon membership; no checkout', () => {
  const author = read('src/app/author.ts');
  assert.match(author, /t\('RTB Flow Terminal is free to use, and the code is open source: the map needs no account and nothing to sign up for\.'\)/); // RTB: RTB Flow Terminal name
  assert.ok(author.includes('RTB Flow Terminal by ramtraderbook (https://github.com/ramtraderbook/RTB-Flow-Terminal), based on LiquidityMapperFast by Karl (https://github.com/Karlheinzniebuhr/LiquidityMapperFast), MIT license'), 'credits ramtraderbook and Karl'); // RTB: credit line
  assert.match(author, /Nothing you do here is sent anywhere except to log in to Plus, read its files with your pass or, if you turn on messages that arrive even when the page is closed, tell this site\\'s server where to send them \(your browser\\'s push address or your Telegram chat\)\. Plus is an optional paid Patreon membership\. It pays for the servers behind the page and gives you access to more of what they store\./);
  assert.ok(!/checkout/.test(author));
});

test('every launch surface names the PnL positions as the Chart deck\'s button does, and none keeps the old words', () => {
  // The old words sold the layer as a count of how many positions are open now. It draws each day's count of the positions open at its end, and
  // since 2026-12-15 follows each one to its close: a box's lines say which of them are still open (the guide's "Every line at once"), never the
  // market's open positions as a whole.
  for (const file of ['src/app/plus/present.ts', 'src/app/plus/button.ts', 'src/app/plus/index.html', 'src/app/public/terms/index.html', 'README.md', 'src/app/guide/content.ts']) {
    const text = read(file).replace(/\s+/g, ' ');
    assert.ok(text.includes(POSITIONS), `${file} names ${POSITIONS}`);
    assert.ok(!/how many are still open|traders opened their BTC positions, and/.test(text), `${file} keeps the old words`);
  }
});

test('under the tiers the PnL positions section keeps a host for its picture beside its words, as the others do; without them there is no such section', () => {
  for (const tiers of [true, false]) {
    const { page, done } = sheet(tiers);
    try {
      const title = page.body.querySelector('#px-f-positions');
      if (!tiers) { assert.equal(title, null); continue; }
      const section = title!.parentElement!.parentElement!;
      assert.ok(section.querySelector('.px-vis'), 'the picture\'s host');
    } finally { done(); }
  }
  const page = read('src/app/plus/page.ts'), entry = read('src/app/plus/sheet-entry.ts');
  for (const file of [page, entry]) assert.match(file, /mountDemo\(stage, \{ control: demoControl, tiers: plusTiers\(\) \}\)/, 'the demo\'s scenes are the tiers\' while they are on');
  assert.match(page, /mountVisuals\(feats\.hosts, \{ tiers: plusTiers\(\) \}\)/, 'the page\'s pictures are the tiers\' while they are on');
  assert.match(entry, /mountVisuals\(visuals, \{ tiers: plusTiers\(\) \}\)/, 'the sheet\'s pictures too');
  assert.match(entry, /mountSide\(visuals\.groups\)/, 'a phone\'s sheet splits the Liq tab\'s ladder');
});

test('the PnL positions\' help and guide say what a dot is, how its position goes on, and why some stand away from the price; the guide, on which screens', () => {
  const p = HELP.positions, help = [p.tip, ...p.body, ...(p.rows ?? []).flat(), ...(p.sections ?? []).flatMap(s => [s.title, ...s.text])].join('\n');
  const guide = SECTIONS.find(s => s.id === 'positions')!.blocks.map(b => b.t === 'keys' ? b.rows.flat().join(' ') : (b as { text?: string }).text ?? '').join('\n');
  for (const [name, words] of [['help', help], ['guide', guide]] as const) {
    assert.ok(!/still hold/.test(words), `${name}: no trader is said to still hold a position`);
    // A circle stands where its position was opened; adding to it is a step of its line (Karl, 2026-12-13: "follow the position until it gets closed").
    assert.match(words, /the price it was opened at/, `${name}: where it stands`);
    assert.match(words, /Where the trader added, the line steps to the new average entry\./, `${name}: what adding does`);
    assert.match(words, /cross\*{0,2} where the position closed, or in an \*{0,2}open ring\*{0,2} at the price now while it is still open/, `${name}: how it ends`);
    assert.match(words, /Days whose history was not recorded show only the positions still open when the day ended, each at its average entry price/, `${name}: the days before`);
    assert.match(words, /Until the next check finds (that|the) position, the box says what the trade did/, `${name}: a trade just made`);
    assert.match(words, /not where price will go/, `${name}: no forecast`);
  }
  assert.match(guide, /so some of those stand away from the candles/, 'the question people asked of the first pictures');
  assert.match(guide, /recorded opening minute/);
  assert.match(guide, /as of the recorded snapshots/);
  assert.match(guide, /a phone/, 'a computer\'s layer, not a phone\'s');
  assert.match(help, /still open when the day ended \(today: at the latest snapshot\)/);
  assert.match(help, /first seen open/);
});

test('the Plus button\'s tip and the help say the split: trader groups side by side, older Depth history and the positions are Plus, the rest free', () => {
  assert.match(read('src/app/plus/button.ts'), new RegExp(`BTC liquidation-level history from before today and the previous \\{n\\} UTC days, and ${POSITIONS.replace(/[+]/g, '\\+')}\\. Everything else stays free\\.`));
  const words = [...HELP.liqLevels.body, ...HELP.depthPane.body].join('\n');
  assert.ok(!/With Plus(?!, Traders is a grid)|\(Plus\)/.test(words), 'no "With Plus" over what is free');
  assert.match(words, /Liquidations and stops, side by side, draws the liquidations beside the stops on one scale\. With Plus, Traders is a grid: tick each group, everyone, the \+PnL or the −PnL traders, for a lane of levels on the map, a profile in the column, or both/);
  assert.match(words, /Today and the previous 7 UTC days are free; older history is part of Plus, and so are views wider than 120 days, read as four-hour rows\./);
  assert.match(words, /A view wider than 120 days reads a row per four hours, with fewer bands: all of Log's, all of Standard's but ±15 %; a band missing there is left out\. That older history is part of Plus\./);
});

test('the Guide\'s Good to know says recordings stay in the browser and what Plus sends, never that nothing leaves the machine', () => {
  const limits = SECTIONS.find(s => s.id === 'limits')!.blocks.flatMap(b => (b as { items?: string[] }).items ?? []).join('\n');
  assert.ok(!/Nothing you do leaves your machine/.test(limits), 'no blanket promise');
  assert.match(limits, /\*\*Recordings stay in your browser\*\*, and clearing the site's data erases them\./);
  assert.match(limits, /With Plus, your browser also sends this site's Plus server a one-time claim when you log in, its key to renew its pass, and its pass to read Plus files\./);
});
