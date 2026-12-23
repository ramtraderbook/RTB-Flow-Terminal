# Fork-added controls carry an asterisk

Options and controls added by RTB Flow Terminal (S14, T15) show a trailing asterisk on their **names** (`Number size*`, `Style*`), so they can be told apart from Karl's original controls. The option **values** inside a list (e.g. `Neutral`, `By side`, `Strong`, `Auto`, `Normal`, `Medium`, `Large`) are not marked: only the control's own name or button label carries it. The mark is not part of any translation key or pack: it is added at render time.

## One place

`src/rtb/ui/ours.ts` holds the whole rule:

- `OURS_MARK = '*'` is the one constant. Set it to `''` to switch off every mark and the foot note.
- `ours(label)` returns `label + OURS_MARK` with no space, once (a label that already ends with the mark is unchanged).
- `oursNote()` returns the translated foot line `* added by RTB Flow Terminal` (`src/rtb/i18n/*.json`, all eleven languages), or `''` when `OURS_MARK` is empty.

## What is marked

Only names a person reads as a control's label: row and heading names, select-row names, switch names and button names. Each call site wraps `ours(t('…'))`; keys in `src/app/i18n/*.json` and `src/rtb/i18n/*.json` stay without the asterisk, so lookups, searches and pack checks keep working. Acronyms that are not translation keys (the `FP` corner tool and phone tab) pass through `ours('FP')` directly, giving `FP*`.

Current call sites:

- Footprint panel (`src/app/footprint/panel.ts`): `Number size`, `Number colours`, `Bar intensity` (their option values `Normal`, `Medium`, `Large`, `Neutral`, `By side`, `Strong`, `Soft` stay plain `t(...)`).
- Footprint panel (`src/app/footprint/candle-levels.ts`): `Candle levels`, `Candle levels colour`, `Point of control per candle`, `Value area per candle`.
- Footprint panel (`src/app/footprint/grouping-panel.ts`): `Price grouping` only; `Auto` and the fixed price-size labels are plain.
- Footprint panel (`src/app/footprint/style-panel.ts`): `Style` only; the default `Bars · sold × bought` and the style option labels are plain.
- Footprint panel (`src/app/footprint/mode-panel.ts`): heading `Footprint mode`, buttons `Enter footprint mode` / `Leave footprint mode`, and rows `Heat behind`, `Candles across`, `Candle levels in the mode`, `Number size in the mode`, `Show statistics under the candles` (their option values stay plain).
- Footprint panel and Bar stats settings (`src/app/footprint/stats-preset-panel.ts`): preset button labels through `ours(preset.labelKey)` (`Footprint`, `Buy / sell detail`), `Back to my rows` and `Show footprint statistics`; the preset table's own label keys in `src/app/footprint/stats-preset.ts` and the guide labels stay plain.
- Footprint mode runtime (`src/rtb/mode/footprint-mode-runtime.ts`): the desktop `FP` corner tool, the `FP` key in the compact toolbar on a wide touch screen and the phone `FP` tab, all through `ours('FP')` (visible as `FP*`).

The fork's existing controls (number colours and bar intensity) follow the same call-site rule. Long descriptions, tooltips, notices and help paragraphs are not marked: that includes the archive notice on the map (a sentence, not a control label), the brand plate (`RTB FLOW`) and the Design Studio look description (`Original RTB Flow Terminal styling`, a note under the look's own label).

An accessible name built from the same visible label string carries the asterisk with it. A separately built `aria-label` stays plain (the FP corner tool's `aria-label` is its unstarred action/tip sentence).

## Foot note

The Footprint panel and the Bar stats settings panel each append the foot note once when `oursNote()` is non-empty. In the Footprint panel it sits near the first rows, right after `Show the footprint` and `Footprint statistics` and before the Footprint mode section, so it is visible without scrolling to the bottom; in Bar stats settings it is appended at the end of the panel. The note is the translation of `* added by RTB Flow Terminal`.

## Guide

The guide keeps plain control names in bold (the existing `tests/rtb-guide-labels.test.mts` still compares them with the unstarred panel labels), and the first RTB section (`footprint-levels`) says: `The asterisk (*) marks names of controls and buttons added by RTB Flow Terminal: they are not part of the original page.` Its translation lives in `src/rtb/guide/i18n/*.json` for all eleven languages. The Footprint mode guide section names the FP corner button, compact-bar key and FP tab plainly.

## Future fork controls

Every new fork-added control label goes through `ours(t('…'))` (or `ours('…')` for a literal/acronym) at its render call site, never by adding `*` to a key or translation. Descriptions, option values and help text stay plain. A panel showing one or more starred controls adds `oursNote()` once, or a `data-tip` where a foot line has no room. Tests: `tests/rtb-ours-mark.test.mts` and `tests/rtb-footprint-pro-t15.test.mts`.
