# Upstream sync 2026-12-23

Merged `upstream/master` into `feat/footprint-pro` (`--no-ff --no-commit`):
34 commits, from `dabd2b79` (feat(book): SP500 and XYZ100 at two groupings joined, ten times finer near the price)
to `04e38f66` (feat(glass): the pointer sends rings across the glass, as in the Studio's miniature, with settings in the Glass tab).

## Conflicts resolved

- `src/app/i18n/{de,es,fr,it,ja,ko,pt,ru,tr,uk,zh}.json` (11 files): both sides carried `Soft` (the fork had added it; upstream added it with the Level style texts). Took upstream's side verbatim for all eleven; valid JSON and the usual one-space formatting.
- `src/app/mobile.css`: fork had a compact "RTB Flow" brand rule; upstream moved the brand to the plate at every width and dropped the short-name rule. Kept upstream's `@media (max-width: 760px)` margin rule; the brand element now uses the RTB plate helper.
- `src/app/store.ts`:
  - Initial state line: kept upstream's new fields (`wavesKept`, `phoneTapeTab`, `ladderLength`, `hand`, `HAND_DEFAULTS`) with the fork's `look: { ...RTB_LEGACY_LOOK }`.
  - `initialState` look/material: kept upstream's first-visit Waves material rule and `wavesKept`; kept the fork's `look` rule (`Object.hasOwn(saved, 'look') ? readLook(saved.look, RTB_LEGACY_LOOK) : { ...RTB_LEGACY_LOOK }`). `readLook`'s own default remains upstream's `DEFAULT_LOOK`.
- `src/app/toolbar.ts`:
  - Tools deck legend: kept upstream's `lmfPlate()` call; changed the shared helper to `textContent: 'RTB FLOW'`, `tip`/`ariaLabel: 'RTB Flow Terminal'`.
  - `#brand`: took upstream's `el('span', { class: 'brand' }, lmfPlate())`; the RTB helper supplies the mark and tip. The fork's `deck('tools', 'RTB FLOW', ...)` call sites survived.
- `src/server/v2/api.mts`: import hunk had fork RTB imports on one side and upstream `hosted-markets.mts` on the other; kept both. Upstream's hosted-markets `others` wiring and the fork's RTB MCP/archive wiring and imports are present.

No conflict needed an edit to `src/app/mobile.css` beyond the hunk above; upstream did not touch `src/server/http.mts` or `src/server/static-assets.mts`.

## Overlay keys

No key existed in both an upstream pack and `src/rtb/i18n/<code>.json`; nothing was removed from the overlays. Guide overlay test and pack coverage pass.

## Our hooks after the auto-merge

All checked hooks are present once and compile:
- `src/app/panes/heat-pane.ts`: RTB imports, archive-notice hook, `#footprintAsk` step wrapper, `paintCandleLevels` still right after `#paintCandles`, `appendCandleLevelLines` still before `paintInfoBox`, archive legend hook. Upstream added `#liqLock`/`#liqWho` to the root append around `#said` and added `miniature()` using `candlesDrawn`; `#footprintAsk`, `FootprintLod`, `#said`, `#drawnType` and `#paintCandles` ordering did not change semantically.
- `src/app/footprint/settings.ts`, `src/app/footprint/panel.ts`, `src/app/panes/lower-panes.ts`: upstream did not touch them; hooks intact (including `addFootprintPreset` in the Bar stats settings builder).
- `src/app/help.ts`: upstream added other topics; the three RTB footprint lines remain once.
- `src/app/boot.ts`, `src/app/i18n.ts`, `src/app/guide/{content,guide,words}.ts`: hooks intact. In `guide/content.ts` upstream added `flow-traders` and edited other sections; the `footprint` anchor remains and `joinRtbGuideSections(SECTIONS)` still runs at the end. Guide loader `guide.ts` was untouched upstream.

## Validation

- `npm run typecheck`: pass (exit 0).
- `npm run build:tools`: pass (exit 0).
- `npm test`: exit 1, 6041 tests, 6038 pass, 3 fail:
  - `app-self-healing` "stale edge copy missing expected final hour..." (known pre-existing fork failure).
  - `chart-type.test` "the Panels deck holds twelve switches..." (known pre-existing; also fails on a pure `upstream/master` export).
  - `toolbar-tools-deck.test` "the Plus button placed..." — new: `tests/toolbar-tools-deck.test.mts:19` still asserts the old fork line `#brand = el('span', { class: 'brand', textContent: 'RTB Flow Terminal' });`, while upstream's `app-dock.test` asserts `#brand = el('span', { class: 'brand' }, lmfPlate());`. The source now uses the RTB `lmfPlate()`; that test needs updating (outside the allowed edit surfaces).
- `npm run build:site`: pass (exit 0).
- Focused i18n/guide/look tests (71) and `rtb-footprint-*` tests (61): all pass.

## Outstanding

- Update `tests/toolbar-tools-deck.test.mts:19` to expect the `lmfPlate()` brand line (the helper keeps the RTB Flow Terminal name); not done because the file is outside this task's allowed edit surfaces.
