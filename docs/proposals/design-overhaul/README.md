# LiquidityMapperFast — UI Design Overhaul & Classic '95 Dark Exploration

## Quick Morning Review

1. **Interactive Design Workbench (no build needed):** open [`studio.html`](./studio.html) directly in Chrome.
   - Press **`1`–`6`** to live-switch across all six cockpit design systems in real time, and press **`Space`** at any time for an instant **A/B flip** against `1 Current (Baseline)` with the exact same open pop-ups and overlays:
     - `1` **Current (Baseline)** — today's Editor cockpit for direct A/B comparison.
     - `2` **Machined Cockpit** — refined modern precision overhaul (calibrated 7% top specular rim & 45% bottom recess, quiet 16% accent latch without colliding with `.chosen` timeframe underlines, recessed LED jewel sockets with restrained 3px glow, single-seam milled split chambers, rim-lit menus & pop-ups, pixel-exact telemetry status bar).
     - `3` **Retro-Futurist '95** — Classic '95 crisp 2px pixel bevels & deep cobalt gradient title bars (`#102d63 → #204d98`) fused with `#0b1017` obsidian data wells, 7px square phosphor LED cores inside 13px sunken Win95 sockets, cyan dotted focus rings (`#92dfff`), avionics cyan-rimmed financial hovercards (`#101820`), and warm dark-amber CRT tooltips.
     - `4` **Classic '95 Pure** — pixel-faithful 9-slice 1995 desktop bevels in both **Classic 95 Light** (historically pure) and **Classic 95 Dark**.
     - `5` **Neo-Workstation** — warm titanium-charcoal architectural 1px bevels, tungsten-amber & ice-teal lamps, sunken LCD status bays.
     - `6` **Precision Workstation (Astra 6.3 Counter-Design)** — 1px machining, 2px corners, `#22272e` chassis / `#2b313a` keycaps / `#11161c` wells, square lamps, restrained `#79baff` selection, zero resting glow.
   - Toggle **`1366×0.85`** (desktop cockpit zoom fit simulation) and **`Glass`** (translucent material preview) right in the studio ribbon.
   - Click any split button's **left half** (toggles LED & live canvas overlay — Scripts cycles production `data-state="on"` + `data-note="running"|"error"`), **right end-cap** (opens dedicated draggable floating settings pop-up), **Theme button** (hover-previews both chrome & heatmap canvas live), **Chart type** menu, **Venues / Coin** modal dialogs, or **right-click the heatmap** for the context menu.
   - Switch to **Component Lab** (with `1×` / `1.5×` / `2×` zoom) to inspect button states, split LEDs, menus, pop-ups, and live WCAG contrast ratios.
   - Switch to **Concept Renders (4)** to inspect the four high-resolution visual explorations (saved in `concepts/`).

2. **Real Implementation Branch (`feat/design-overhaul`):**
   - Checked out in `.tmp/design-overhaul` (leaving `master` and `8787`'s `dist/` untouched).
   - Implements **`Classic 95 Dark` (`classicdark`)** in `src/app/theme.ts` and complete dark-bevel 9-slice SVG pixel maps, cobalt gradient title bars, 7px phosphor square toolbar LEDs, etched scrollbar thumbs & arrow keys, dark-amber tooltips, avionics `#101820` financial hovercards, and Editor-frame **Machined Cockpit** micro-details in `src/app/chrome.css`.
   - To preview the branch live on Windows `8787`, build from `.tmp/design-overhaul` in PowerShell (`npm run typecheck && npm run build:site`).

---

## Classic 95 Dark (`classicdark`) Colour & Bevel Architecture (Verified Ratios)

| Token | Hex | Verified Contrast / Role |
| --- | --- | --- |
| `bg` / `panel` / `well` | `#101216` / `#161920` / `#0b1017` | Deep obsidian CRT wells (`text` 15.68:1 on `bg`, 16.0:1+ on `well`) |
| `face` / `title` | `#262a33` | Anodized gunmetal-slate 1995 chassis (`text` 12.02:1, `muted` 5.87:1) |
| `edgeLit` / `hi` | `#687182` / `#424856` | Outer & inner top-left 2px bevel highlights |
| `lo` / outer shadow | `#0b0d10` / `#060709` | Inner & outer bottom-right crisp 2px shadows |
| `edge` | `#778295` | Steel outline (**4.50:1** on `panel`, **3.70:1** on `face`) |
| `bar` / gradient / `barText` | `#153a7a` / `#102d63 → #204d98` / `#f4f7ff` | Luminous Win95 cobalt title bar (**≥ 7.61:1** across gradient, **10.22:1** solid) |
| `text` / `muted` / disabled | `#e6ebf5` / `#9ca6ba` / `#8993a6` | Phosphor ivory, technical pewter, engraved disabled (**4.64:1** on `face`) |
| `bid` / `ask` | `#22e39e` / `#ff5c6c` | Phosphor emerald-mint (**11.20:1** on `bg`) & coral-crimson (**6.25:1** on `bg`) |
| `poc` / `vwap` | `#c48aff` / `#f2d95c` | Orchid-violet (also `plusTone`, >55° hue clearance) & phosphor gold |
| `--bv-tip` | `#221e13` / `#f6e7be` / `#8a7338` | Warm dark-amber CRT tooltips & notices (**13.53:1** text) |
| `--bv-hc-*` | `#101820` / `#e6ebf5` / `#a5bac9` / `#3b7ea1` | Dedicated dark-bevel financial hovercard with cyan hairline |

---

## Astra 6.3 (`gpt-6.3-astra`) Critique & Incorporated Fixes

Astra 6.3 reviewed the branch diff, `studio.html`, and all 4 concept renders via Codex CLI. Every P0/P1 defect and high-impact refinement was incorporated:
- **Fixed P0 CSS cascade bugs in `src/app/chrome.css`:** moved target selectors & `::before` pseudo-elements *outside* `:where([data-frame="editor"])` (previously `:where()` zeroed specificity so panels/menus/hovercards/statusbar lost the cascade, and `::before` inside `:where()` is invalid CSS Selectors L4 and silently dropped all 5 LED socket rules).
- **Fixed P0 Bevel Scripts/Notify state masking:** explicit bevel & dark-bevel overrides for `[data-note="running"]`, `[data-note="error"]`, and `.notify-btn[data-state="locked"]` so failed Scripts never appear as healthy checkmarks.
- **Fixed P1 ergonomics & geometry:** kept Editor statusbar at exact 16px original spacing (`8px` gap + `7px` padding + `1px` border) mirrored onto `.status-forms` for `StatusBar.widest()`; compensated 1px vs 3px double deck border with `6px` horizontal padding; removed redundant bottom latch stripe that competed with `styles.css`'s `.chosen` timeframe underline; restricted 18px bevel `.split-cfg` width to desktop `:not([data-bar="compact"])`; restored visible dark-bevel focus indicators on buttons (`#92dfff` dotted), text inputs (`2px solid var(--ui)`), selects, and menu rows; removed opaque LMF legend halo in Glass mode.
- **Upgraded `Classic 95 Dark` retro-futurist aura:** `#0b1017` CRT wells, `#778295` edge, `#102d63 → #204d98` cobalt title bar gradient, 7px square phosphor LED cores inside 13px sunken Win95 sockets, etched scrollbar thumbs on `#111419` tracks, and `#101820` cyan-rimmed financial hovercards.
- **Upgraded `studio.html`:** synced palettes to exact `src/app/theme.ts` values, added Astra 6.3's **`6 · Precision Workstation`** counter-design, added **`Space` A/B Baseline** toggle, **`1366×0.85`** and **`Glass`** preview toggles, production `data-state` + `data-note` LED modeling, live canvas theme hover-preview, and dedicated pop-ups for all 14 settings buttons.
