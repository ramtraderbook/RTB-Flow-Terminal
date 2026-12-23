# Fork-added controls carry an asterisk

Options and controls added by RTB Flow Terminal (S14) show a trailing asterisk on their **names** (`Colours*`), so they can be told apart from Karl's original controls. The mark is not part of any translation key or pack: it is added at render time.

## One place

`src/rtb/ui/ours.ts` holds the whole rule:

- `OURS_MARK = '*'` is the one constant. Set it to `''` to switch off every mark and the foot note.
- `ours(label)` returns `label + OURS_MARK` with no space, once (a label that already ends with the mark is unchanged).
- `oursNote()` returns the translated foot line `* added by RTB Flow Terminal` (`src/rtb/i18n/*.json`, all eleven languages), or `''` when `OURS_MARK` is empty.

## What is marked

Only names a person reads as a control's label: row and heading names, option names, switch names and button names. Each call site wraps `ours(t('…'))`; keys in `src/app/i18n/*.json` and `src/rtb/i18n/*.json` stay without the asterisk, so lookups, searches and pack checks keep working.

Current call sites:

- Footprint panel (`src/app/footprint/panel.ts`): `Number colours` (`Neutral`, `By side`) and `Bar intensity` (`Strong`, `Medium`, `Soft`).
- Footprint panel (`src/app/footprint/candle-levels.ts`): `Candle levels`, `Point of control per candle`, `Value area per candle`.
- Footprint panel (`src/app/footprint/grouping-panel.ts`): `Price grouping`, `Auto` and the fixed price-size options.
- Footprint panel and Bar stats settings (`src/app/footprint/stats-preset-panel.ts`): `Show footprint statistics`, `Footprint`, `Back to my rows`.

The fork's existing controls (number colours and bar intensity) follow the same call-site rule. Long descriptions, tooltips, notices and help paragraphs are not marked: that includes the archive notice on the map (a sentence, not a control label), the brand plate (`RTB FLOW`) and the Design Studio look description (`Original RTB Flow Terminal styling`, a note under the look's own label).

An accessible name built from the same visible label string carries the asterisk with it. A separately built `aria-label` stays plain.

## Foot note

The Footprint panel and the Bar stats settings panel each append the foot note once when `oursNote()` is non-empty (`const foot = oursNote(); if (foot) body.append(note(foot));`). The note is the translation of `* added by RTB Flow Terminal`.

## Guide

The guide keeps plain control names in bold (the existing `tests/rtb-guide-labels.test.mts` still compares them with the unstarred panel labels), and the first RTB section (`footprint-levels`) says: `The asterisk (*) marks controls added by RTB Flow Terminal: they are not part of the original page.` Its translation lives in `src/rtb/guide/i18n/*.json` for all eleven languages.

## Future fork controls

Every new fork-added control label goes through `ours(t('…'))` at its render call site, never by adding `*` to a key or translation. Descriptions and help text stay plain. A panel showing one or more starred controls adds `oursNote()` once, or a `data-tip` where a foot line has no room. Tests: `tests/rtb-ours-mark.test.mts`.
