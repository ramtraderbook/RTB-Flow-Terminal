// The guide's look, where a rule written for many elements can undo one written for a single one: what the selectors weigh against each other.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

/** A list of selectors, one by one: split at the commas that stand in no parentheses. */
function apart(list: string): string[] {
  const out = ['']; let depth = 0;
  for (const ch of list) {
    if (ch === ',' && !depth) { out.push(''); continue; }
    if (ch === '(') depth++; else if (ch === ')') depth--;
    out[out.length - 1] += ch;
  }
  return out.map(sel => sel.trim().replace(/\s+/g, ' '));
}

/** The classes, attributes and pseudo-classes a selector weighs, as a browser counts them: none in `:where()`, the heaviest of the list in `:is()` and `:not()`. */
function weight(sel: string): number {
  const inner = /:(where|is|not)\(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)/.exec(sel);
  if (!inner) return sel.match(/[.#][\w-]+|\[[^\]]*\]|:[\w-]+/g)?.length ?? 0;
  return weight(sel.replace(inner[0], '')) + (inner[1] === 'where' ? 0 : Math.max(...apart(inner[2]!).map(weight)));
}

test('in the contents list the number of the section being read stands on the ground its colour is made for, in every design and on the pop-up glass', () => {
  // `.guide-link.on .num` sets its colour for the accent it lays under it. The pop-up glass gave all the numbers one ground, in a rule that weighs
  // more: the picked one was white on near-white (1.06 : 1) or dark on dark in 16 of the 17 designs (2026-12-22). So such a rule leaves it out.
  const own = weight('.guide-link.on .num');
  assert.deepEqual([own, weight(':where([data-design="neows"]:not([data-frame="bevel"])) :is(.guide-link .num, .guide-hit .num)'), weight(':root[data-material="glass"][data-glass]:not([data-frame="bevel"], [data-frame="textmode"]) :is(.coin-tag, .guide-link .num)')], [3, 2, 6], 'weighed as a browser does');
  // Every rule that gives such a number a ground, and what it says of the entry the number is in: nothing, that it is the picked one, or that it is not.
  const grounds = fs.readdirSync('src/app', { recursive: true, encoding: 'utf8' }).filter(file => file.endsWith('.css')).flatMap(file =>
    [...fs.readFileSync(`src/app/${file}`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(rule => /(?:^|;)\s*background(?:-color|-image)?\s*:/.test(rule[2]!)).flatMap(rule => apart(rule[1]!)
        .flatMap(sel => [...sel.matchAll(/\.guide-link(\S*) \.num(?![\w-])/g)].map(m => ({ sel, entry: m[1]!, body: rule[2]! })))));
  assert.ok(grounds.some(g => g.entry === '.on') && grounds.some(g => g.sel.includes('[data-material="glass"]')), 'the picked one has a ground of its own, and the others the glass\'s');
  assert.deepEqual(grounds.filter(g => !g.entry.includes('.on') && weight(g.sel) >= own).map(g => g.sel), []);
  // The accent's text colour reads at 4.5 : 1 on the accent itself; on one lightened by a gradient, 3.8 in the default look.
  assert.deepEqual(grounds.filter(g => g.entry === '.on' && g.body.includes('var(--on-ui') && !/background: var\(--ui\);/.test(g.body)).map(g => g.sel), []);
});
