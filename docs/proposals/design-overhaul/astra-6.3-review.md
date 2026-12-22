# Design review — LiquidityMapperFast

**Verdict: keep Machined Cockpit as the default Editor direction. Make Classic 95 Dark the retro-futurist hybrid. Keep Classic 95 Light historically faithful. Skip a fifth production frame.**

The central design problem is visual hierarchy. Forty illuminated controls above a saturated financial heatmap compete with the information people came to read.

I inspected the working-tree diff against `master`, the studio, its README, and all four JPGs recovered from the checkout. All 21 theme tests pass. The production CSS assessment is static, with calculated contrast ratios. I could not verify rendered browser screenshots.

## A. Production defects — fix before judging the design

| Priority | Location | Finding and correction |
|---|---|---|
| **P0** | `chrome.css:95–144` | Most of the Machined overhaul loses the cascade. Entire selectors inside `:where()` have zero specificity. Existing button backgrounds, panel shadows, menu resets, hovercards and status gaps win. Put only the frame qualifier inside `:where()`. |
| **P0** | `chrome.css:113–127` | All five Editor LED shadow selectors put `::before` inside `:where()`. Those selectors cannot match. Move the pseudo-element outside. |
| **P0** | `chrome.css:354–361` | Bevel's high-specificity checked lamp overrides Scripts' running/error backgrounds. Locked Notify also loses its amber indication. A failed script can look healthy. Add explicit bevel states for each. |
| **P1** | `chrome.css:379,386,506` | Keyboard focus disappears from text fields. Selects rely on a weak navy fill change. Menu focus looks identical to hover. Restore visible keyboard-specific indicators. |
| **P1** | `chrome.css:342,665` | The unconditional 18px bevel settings key overrides the phone sheet's 44px width. Compact mode also shrinks its icon to 11px. Restrict the desktop rule to `:not([data-bar="compact"])`. |
| **P1** | `chrome.css:139–144` | The status gap remains 16px because `.statusbar` wins. Padding and border add another 9px. Even after repairing specificity, 8+8+1 equals 17px. Use an 8px gap, 7px padding and 1px border. Mirror the measuring copy. |
| **P1** | `chrome.css:193–201` | Changing seven deck borders from 3px to 1px removes 28px of intrinsic horizontal geometry. That changes fitting thresholds. Compensate the padding or explicitly approve the new geometry. |

The selector repair should look like this.

```css
:where([data-frame="editor"]) .led-btn[data-state="on"]::before {
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--bid) 48%, transparent);
}

:where([data-frame="editor"]) .menu-item:is(:hover, :focus-visible) {
  box-shadow: inset 2px 0 var(--ui);
}

:where([data-frame="editor"]) .statusbar {
  column-gap: 8px;
}
```

Delete the five repeated, enormous button exclusion lists. Introduce a positive `.keycap` class for tactile controls. Every future button currently risks inheriting an unintended treatment.

### Contrast findings

The proposal README overstates several ratios.

| Actual pair | Contrast | Recommendation |
|---|---:|---|
| `#656e7e` edge / panel | 3.42:1 | Correct the claimed 3.8 |
| Same edge / face | 2.80:1 | Use `#778295` → 3.70 |
| `#687182` bevel highlight / face | 2.92:1 | Strengthen meaningful boundaries |
| Navy selection / face | 1.31:1 | Add a contrasting focus indicator |
| `#6b7385` disabled / face | 3.02:1 | Use `#8993a6` → 4.64 |
| Locked amber / Light face | 2.04:1 | Use derived `--caution` → 4.79 |
| Deep Teal `--ui` / latched fill | 2.81:1 | Reduce tint from 24% to 16% → 3.13 |

Disabled controls are exempt from the contrast minimum. They should still be readable. Decorative bevels needn't individually pass, but essential state indicators need 3:1 against adjacent surfaces. [WCAG non-text contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)

**Glass:** The deck transparency reset is sensible. The 3px opaque `var(--face)` halo around the LMF legend survives it. Remove that halo in Glass. Preserve `.glass-over`, solid hovercards and opaque focused controls. Test against bright yellow liquidity walls.

**Phone:** Preserve the 46px menu rows. Restore 44px split targets and 18px glyphs. A 22px desktop control at 0.85 zoom occupies just 18.7 CSS pixels visually. Audit adjacent targets against the [WCAG target-size exceptions](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html).

## B. Classic 95 Dark — make it unmistakable

**Render 01 has the strongest identity. Render 04 has the strongest component vocabulary.** Combine them selectively.

The aesthetic should resemble a 1997 financial workstation built with unusually expensive display hardware.

| Component | Counter-design |
|---|---|
| Chassis | Keep `#262a33`. Push data wells to `#0b1017`. Preserve exact 2px nine-slice geometry. |
| Buttons | Retain hard pixel bevels. Hover brightens the upper edge. Press reverses the bevel. Latch uses restrained dither with a short cyan indicator. |
| Title bars | `linear-gradient(90deg,#102d63,#204d98)`. Ivory `#f4f7ff` retains at least 7.61:1. Add three etched grip lines beside the close key. |
| Menus | Retain the 18px left gutter. Bullet for exclusive choices, check for independent switches. Currently desktop switches receive bullets too. |
| Focus | `outline:1px dotted #92dfff; outline-offset:-4px`. Keep the ring inside crowded keys. Give input fields a solid 2px ring. |
| Feature lamps | Retain the 13px sunken socket. Replace toolbar checks with a 7px square phosphor core, one bright upper-left pixel and restrained illumination. Keep actual form checkboxes checked. |
| Scrollbars | Keep 16px arrows. Darken the track to `#111419`, raise the thumb to `#424856`, and add three horizontal grip strokes. |
| Hovercards | Reserve amber for explanatory tips. Financial hovercards should use `#101820`, ivory figures, `#a5bac9` labels and a cyan hairline. |

Two important refinements:

- **Stop using the same underline for two meanings.** `styles.css:509` already underlines the timeframe chosen while another is drawn. The new latch stripe competes with that signal. Reserve the underline for `.chosen`. Use the reversed bevel and tinted face for the drawn timeframe.
- **Generate the SVG palette from one source.** `theme.ts` and embedded SVGs already disagree about shadow values. Custom dark bevel themes inherit fixed gunmetal assets even after editing their colours. Generate the pixel maps from resolved chrome tokens when applying a theme.

Avoid scanlines, animated glow, bloom and decorative CRT noise. The heatmap already supplies the spectacle.

## C. Machined Cockpit — precision at 22px

Render 02 is the best production starting point. Render 04 exaggerates illumination beyond what the actual cockpit can accommodate.

| Element | Recommended treatment |
|---|---|
| Idle keycap | Dark top highlight at 7% text, bottom recess at 45% `--lo`. No gradient across every key. |
| Hover | 6% text tint dark, 4% light. Brighten the border without changing dimensions. |
| Pressed | Reverse the inset edges. Remove blur and transitions on press. |
| Latched | 16% `--ui` tint, 1px accent border. Remove the additional full-width 2px stripe. Apply equivalent hierarchy to Light, which currently retains heavy inverse slabs. |
| Split key | Keep the 10px settings glyph. Distinguish the chamber with a single seam and 12% recessed fill. Give each half independent focus and hover. |
| LEDs | Empty socket when off, solid core when on. Limit glow to 3px at 25% opacity. Reserve amber for pending/locked and coral for error. |
| Decks | One quiet engraved outline. Keep 10px legends. The studio's 9px headings become too small at 0.85. |
| Menus | 2px rail on the focused row only. Use unboxed, right-aligned 10px monospace shortcuts. Preserve the current selection tick. |
| Pop-ups | Keep the 26px header. Add one top highlight and a darker lower divider. Use `0 6px 16px var(--shadow)` plus a 1px rim. |
| Hovercards | Use a 1px outline and `0 2px 6px var(--shadow)`. A 20px shadow obscures too much nearby price information. |

`--warn` is derived from the sell colour in `theme.ts`. It is the wrong token for running Scripts. Use `--caution` for pending and `--warn` for failure. Supplement colour with distinct marks and expose toggle state through `aria-pressed`.

## D. Studio — make tomorrow's review decisive

**The studio currently misrepresents production.** Its attractive results cannot establish whether this branch achieves them.

- `studio.html:1153–1206` duplicates production palettes with different values. Slate even substitutes `#d4dae4` for production's `#b2b8c4`, making readability look better.
- `:1245–1252` allows Current and Machined to inherit Classic Dark colours. Baseline comparisons become contaminated.
- `:1255–1273` audits raw palette pairs. It misses composited fills, interaction states, actual SVG boundaries and Glass.
- `:1042–1047` models running/error as `data-state`. Production uses `data-state="on"` plus `data-note`.
- Its toolbar wraps independently of production's `arrangeBar()` and 0.85 zoom floor.
- `:1862–1875` caps FPS at 60 and discards long frames. Remove it as performance evidence.

### My sixth direction — Precision Workstation

Use render 03's restrained hierarchy, render 02's construction and render 01's decisive state contrast.

| Token | Value |
|---|---|
| Canvas | `#101317` |
| Chassis | `#22272e` |
| Keycap | `#2b313a` |
| Well | `#11161c` |
| Text | `#e5ebf2` |
| Secondary | `#a2afbe` |
| Selection | `#79baff` |
| Caution | `#f2bd61` |

One-pixel machining, 2px corners, square lamps, restrained blue selection, zero resting glow. Preserve market colours exclusively for market information wherever possible.

**The highest-value studio upgrade is a synchronized A/B mode.** Freeze the same chart, pointer, panel and control states. Let Karl alternate between production and candidate with Space, at 1366×768, 1600×900 and phone portrait. Include Glass, long translations, failed Scripts, locked audio and keyboard navigation.

Finally, replace the stylesheet substring assertions in `tests/app-theme.test.mts:320–349` with complementary browser tests for computed shadows, pseudo-elements, focus visibility, split widths and status measurement. The current green test suite accepts precisely the cascade defects identified above.

**Ship order:** repair the cascade and state semantics, establish production-faithful comparison, refine Classic Dark, then simplify Machined. No additional decoration until those first two steps are complete.