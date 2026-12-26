// Plus was free for now (owner's decision, 2026-11-24; the pages said so from 2026-12-01). At the launch of the tiers the pages a visitor reads
// (the terms, privacy and refund pages, the Plus page's description, the guide's Plus section) say Plus is a membership on Patreon, which takes
// its payments and refunds, and name no other seller. The app keeps its free-for-now words for the state without the tiers (PLUS_TIERS
// false): the Plus page then says "Free for now" and offers nothing to buy, activate or bring back.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PLUS_FREE, plusFree, plusTiers } from '../src/app/plus/config.ts';
import { availability } from '../src/app/plus/present.ts';
import { SECTIONS } from '../src/app/guide/content.ts';

const read = (file: string): string => fs.readFileSync(path.join(process.cwd(), file), 'utf8');
/** A page's words as a visitor gets them: without its HTML comments (notes for whoever edits the file). */
const visible = (html: string): string => html.replace(/<!--[\s\S]*?-->/g, '');
const LEGAL = ['src/app/public/terms/index.html', 'src/app/public/privacy/index.html', 'src/app/public/refunds/index.html'];

test('the pages a visitor reads say Plus is a membership on Patreon, which takes its payments and refunds, and name no other seller', { skip: !PLUS_FREE }, () => {
  for (const file of [...LEGAL, 'src/app/plus/index.html']) {
    const html = visible(read(file));
    assert.ok(!/Paddle|Merchant of Record|seller of record/i.test(html), `${file} names another seller`);
    assert.ok(!/free for now/i.test(html), `${file} still says Plus is free for now`);
    assert.match(html, /Patreon/, `${file} names Patreon`);
  }
  const [terms, privacy, refunds] = LEGAL.map(file => visible(read(file))) as [string, string, string];
  assert.match(terms, /Plus, the paid part, is a membership on Patreon/);
  assert.match(terms, /<a href="https:\/\/www\.patreon\.com\/c\/KarlNiebuhr\/membership">/);
  assert.match(terms, /Logging in with Patreon tells this site's Plus server your Patreon account id, and the server checks it against its list of paying members\./);
  assert.match(terms, /it opens the BTC liquidation-level history from before today and the previous seven UTC days/);
  assert.match(terms, /Patreon takes the payments for Plus and handles tax under its own terms\. A refund is asked for in Patreon's Billing History, and the creator reviews it/);
  assert.match(terms, /it takes effect at their next payment at the earliest\./);
  // The rule the data credit's section points to ("as above") stays, as that section does.
  assert.match(terms, /<li>Plus is for your own reading of the charts\. Copying its files in bulk, republishing them or building a service from them is not allowed\.<\/li>/);
  assert.match(terms, /<h2 id="data-credit">Using the page's data in your own site or app<\/h2>/);
  assert.match(refunds, /open Settings &gt; Billing History on Patreon, find the payment, click the three dots beside it and choose Request refund\./);
  assert.match(refunds, /The creator approves or declines the request, and Patreon can step in after a decline\. A membership bought in Patreon's iOS app is refunded through Apple\./);
  assert.match(refunds, /<a href="https:\/\/support\.patreon\.com\/hc\/en-us\/articles\/360021113811" target="_blank" rel="noopener">/);
  assert.match(refunds, /This site takes no payment itself/);
  assert.ok(!/60 days|60-day/i.test(refunds), 'Patreon\'s own limit is not repeated here');
  assert.match(privacy, /except short-lived ones on plus\.liquiditymapper\.com while you log in to Plus with Patreon/);
  assert.match(privacy, /keeps the list of paying members as keyed hashes of their Patreon user ids, each with its Plus level, and, only if a key is ever revoked, a record that ends that key\./);
  assert.match(privacy, /While a login completes, it holds a sealed note of it for up to two minutes\./);
  assert.match(privacy, /Your browser keeps your key and its pass; both carry your Patreon user id \(a number\), and neither holds your name or email\./);
  assert.match(privacy, /sets short-lived cookies on plus\.liquiditymapper\.com that tie the login to your browser; they serve that login only\./);
  assert.match(privacy, /It keeps no names, emails or payment details\./);
  assert.match(privacy, /On patreon\.com, Patreon's own privacy policy applies\./);
  assert.match(privacy, /<h2>What is counted<\/h2>/, 'what is counted stays');
  // The date each page last changed: the launch's, written in on the day.
  for (const file of LEGAL) assert.match(read(file), /last changed (\{LAUNCH DATE\}|\d{1,2} [A-Z][a-z]+ 20\d\d)</, file);
  const plus = SECTIONS.find(s => s.id === 'plus');
  assert.ok(plus, 'the guide keeps its Plus section (links point to its id)');
  assert.equal(plus.title, 'Plus');
  const words = plus.blocks.map(b => (b as { text?: string }).text ?? '').join(' ');
  assert.match(words, /\$10 a month through Patreon/);
  assert.match(words, /It adds six things: the whole history, trader groups side by side, trade history on the chart, \PnL positions, Compass signals on your phone, and self-healing local history\./);
  assert.match(words, /\*\*What stays free\.\*\* The map and all its tools are free, and so is the Compass in the Macro view\./, 'the Compass is everyone\'s; its signals by message are what Plus adds');
  assert.ok(!/free for now|Paddle|checkout|receipt/i.test(words), 'the guide\'s Plus section sells nothing but the membership');
});

test('while Plus is free without the tiers, the Plus page says "Free for now" and offers no price, key or receipt', () => {
  if (plusFree() && !plusTiers()) assert.equal(availability(), 'Free for now');
  const source = read('src/app/plus/page.ts');
  // The hero: the pill alone; no price, no "Activate a key", no "Plus is on", no row at the end of the page.
  assert.match(source, /function drawTop\(buying: boolean\): void \{\s*\/\/[^\n]*\n\s*if \(plusFree\(\)\) \{\s*if \(pricePill\) pricePill\.hidden = false;\s*for \(const part of \[onPill, cta, top, topFine, endBox\]\) part\.hidden = true;\s*return;\s*\}/);
  // Under the hero: one section, in place of the membership, the not-on-sale section and the key box.
  assert.match(source, /function drawRest\(buying: boolean\): void \{\s*\/\/[^\n]*\n\s*if \(plusFree\(\)\) \{ rest\.replaceChildren\(freeSection\(\)\); return; \}/);
  const section = source.slice(source.indexOf('function freeSection()'), source.indexOf('function drawTop('));
  assert.match(section, /t\('Free for now'\)/);
  assert.match(section, /t\('Everything Plus opens is in the map for everyone, with no key and no payment\.'\)/);
  assert.match(section, /el\('a', \{ class: 'go', href: '\.\.\/', textContent: t\('Open the map'\) \}\)/);
  assert.ok(!/el\('button'|el\('input'|el\('form'/.test(section), 'nothing to press or type');
  // The foot: no strip with "Cancel anytime", and no seller to write to about a payment (under the tiers the strip and Patreon's line).
  assert.match(source, /foot\.append\(\.\.\.\(plusFree\(\) && !plusTiers\(\) \? \[\] : \[trust\(\)\]\),/);
  assert.match(source, /plusFree\(\) \? t\('Questions about the page: \{email\}\.', \{ email: PLUS_CONTACT \}\)/);
  // What Plus adds: no "Without Plus, the last 7 days" while there is no without (under the tiers there is again).
  assert.match(read('src/app/plus/present.ts'), /since\.textContent = plusFree\(\) && !plusTiers\(\)\s*\? \(first !== null \? t\('Every snapshot since \{date\}, about every half hour\.', \{ date: day\(first\) \}\) : t\('Every snapshot since recording began, about every half hour\.'\)\)/);
});

test('the free texts are said in every language, with their placeholders, and none names a seller', () => {
  const texts = ['Free for now', 'Everything Plus opens is in the map for everyone, with no key and no payment.', 'Every snapshot since {date}, about every half hour.',
    'Every snapshot since recording began, about every half hour.', 'Questions about the page: {email}.'];
  for (const lang of ['de', 'es', 'fr', 'it', 'ja', 'ko', 'pt', 'ru', 'tr', 'uk', 'zh']) {
    const pack = JSON.parse(read(`src/app/i18n/${lang}.json`)) as Record<string, string>;
    for (const text of texts) {
      const said = pack[text];
      assert.ok(said && said !== text, `${lang}: ${text}`);
      assert.ok(!/Paddle/.test(said), `${lang}: ${text}`);
      for (const holder of text.match(/\{\w+\}/g) ?? []) assert.ok(said.includes(holder), `${lang}: ${text} keeps ${holder}`);
    }
  }
});
