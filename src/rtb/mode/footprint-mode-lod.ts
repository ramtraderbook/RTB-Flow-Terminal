// RTB: footprint mode heat strength at the map's LOD seam (S8, T15): one pure pass-through, identity outside the mode.
import type { LodFrame } from '../../app/panes/footprint.ts';

/** Active mode heat strength, or null outside the mode; set by the runtime on enter/leave/setting/theme changes. */
let activeHeat: number | null = null;

export function setFootprintModeHeat(factor: number | null): void {
  activeHeat = typeof factor === 'number' && Number.isFinite(factor) ? factor : null;
}

export function footprintModeHeat(): number | null { return activeHeat; }

/**
 * RTB: the extra room right of the live candle (in time, ms) a price tag reaching `roomPx` CSS px into a plot `plotW` wide asks for, so the
 * mode's framing keeps the live candle's whole slot (its column, frames and figures) left of the tag (phone details S1/S2).
 */
export function modeTagRoomTime(roomPx: number, plotW: number, span: number): number {
  return Number.isFinite(roomPx) && roomPx > 0 && Number.isFinite(plotW) && plotW > 0 && Number.isFinite(span) && span > 0 ? roomPx / plotW * span : 0;
}

/** The candle and layout a phone's tag room is held for: a change here measures afresh; a text change inside it only grows the room. */
export interface ModeTagRoomLayout {
  readonly candle: number;
  readonly paneW: number;
  readonly plotW: number;
  readonly timeframe: string;
  readonly slim: boolean;
  readonly instrument: string;
  readonly coin: string;
}

/** RTB: the candle-and-layout key of the tag room (without the tag text: the room only grows within one candle and layout). */
export function modeTagRoomBaseKey(o: ModeTagRoomLayout): string {
  return `${o.candle}|${o.paneW}|${o.plotW}|${o.timeframe}|${o.slim ? 1 : 0}|${o.instrument}|${o.coin}`;
}

/** RTB: the key of one tag-text shape (digits normalised): a shape change re-measures, while digits alone keep it. */
export function modeTagRoomKey(o: ModeTagRoomLayout & { readonly text: string }): string {
  const digits = String(o.text ?? '').replace(/\d/g, '8');
  return `${modeTagRoomBaseKey(o)}|${digits.length}|${digits}`;
}

/** The room held for a candle and layout: the widest measured so far in it (px). */
export interface ModeTagRoomState { readonly baseKey: string; readonly measureKey: string; readonly px: number }

/**
 * RTB: hold the live price tag's room. It starts afresh at a new candle or layout (instrument, coin, timeframe, pane/plot width, SLIM) and
 * within one candle and layout it only GROWS: the widest measured tag shape so far is kept, so crossing a tag-width boundary moves the
 * live edge at most once however often the price crosses back and forth, and never back within the candle. `measure` is called only when
 * the base or the tag-text shape changed; the same shape returns the held state untouched.
 */
export function nextModeTagRoom(held: ModeTagRoomState | null, input: { readonly baseKey: string; readonly measureKey: string; readonly measure: () => number }): ModeTagRoomState {
  if (held && held.baseKey === input.baseKey && held.measureKey === input.measureKey) return held;
  const raw = input.measure();
  const px = Number.isFinite(raw) && raw > 0 ? raw : 0;
  if (!held || held.baseKey !== input.baseKey) return { baseKey: input.baseKey, measureKey: input.measureKey, px };
  return { baseKey: held.baseKey, measureKey: input.measureKey, px: Math.max(held.px, px) };
}

/**
 * While the mode is active the heat map stays at full strength inside its canvas (so the shader and the 2D fallback
 * keep the ramps colour, not a washed grey), and our stylesheet applies the theme-derived strength to that canvas
 * alone. Off clears it. Outside the mode the frame is the very object upstream produced, untouched (S3).
 */
export function footprintModeLod<T extends Pick<LodFrame, 'heatmapOpacity'>>(frame: T): T {
  if (activeHeat === null) return frame;
  return { ...frame, heatmapOpacity: activeHeat > 0 ? 1 : 0 };
}

interface LiveFollowState {
  manual: boolean;
  initialized: boolean;
  lastSpan: number;
  baselineMargin: number | null;
  lastRightEdge: number | null;
  lastLanes: number | null;
  alignFirst: boolean;
}
const liveFollow: LiveFollowState = { manual: false, initialized: false, lastSpan: 0, baselineMargin: null, lastRightEdge: null, lastLanes: null, alignFirst: true };
function clearLiveFollow(alignFirst = true): void {
  liveFollow.manual = false;
  liveFollow.initialized = false;
  liveFollow.lastSpan = 0;
  liveFollow.baselineMargin = null;
  liveFollow.lastRightEdge = null;
  liveFollow.lastLanes = null;
  liveFollow.alignFirst = alignFirst;
}

/**
 * Clear the live-follow manual suppression (entering/leaving/refitting the mode, timeframe changes, recentre or jumpToNow).
 * `alignFirst` says whether the first following frame may move the view to the mode's fresh candle edge (true for a follow
 * entry or a recentre; false when entering/refitting from a static historical view, so the first manual release does not snap).
 */
export function resetFootprintModeLiveFollow(alignFirst = true): void { clearLiveFollow(alignFirst); }

/**
 * Mode live-follow decision: keep the whole slot of the candle under way (plus its right padding) inside the plot by working out
 * the right edge fresh each frame from the current candle's slot, never by accumulating a margin. It does nothing outside the mode,
 * in replay, with a span under one candle plus its padding, or after a real manual time pan/zoom until the runtime/user recentres,
 * changes timeframe or re-enters. A rewritten `#liveMargin` that still implies the right edge the hook last set (within 2.5 px
 * worth of time: vertical panned wobble, price drag/wheel, drawing drag) or that follows a layout change (lane count changed:
 * liquidation lanes added) is adopted as the new baseline and following continues. A plot-width/price-axis change is not a
 * layout signal (it never rewrites the margin), so a real pan with the finger down stays manual. Manual zooms are seen by a span change.
 */
export function footprintModeLiveFollow(
  view: { t0: number; t1: number },
  now: number,
  tfMs: number,
  replaying = false,
  liveMargin?: number,
  plotW?: number,
  lanes?: number,
  laneShare = 0,
  liveRoomPx = 0,
): number {
  if (activeHeat === null) { clearLiveFollow(); return 0; }
  if (replaying) {
    liveFollow.initialized = false; liveFollow.lastSpan = 0; liveFollow.baselineMargin = null;
    liveFollow.lastRightEdge = null; liveFollow.lastLanes = null;
    return 0;
  }
  const span = view.t1 - view.t0;
  if (!(tfMs > 0) || !(span > 0) || !Number.isFinite(now) || !Number.isFinite(view.t0) || !Number.isFinite(view.t1)) return 0;
  const width = typeof plotW === 'number' && Number.isFinite(plotW) && plotW > 0 ? plotW : 200;
  const tol = 2.5 * span / width;
  let layoutChanged = false;
  if (typeof lanes === 'number' && Number.isFinite(lanes)) {
    const n = Math.round(lanes);
    if (liveFollow.lastLanes !== null && n !== liveFollow.lastLanes) layoutChanged = true;
    liveFollow.lastLanes = n;
  }
  if (typeof liveMargin === 'number' && Number.isFinite(liveMargin)) {
    if (liveFollow.baselineMargin === null) liveFollow.baselineMargin = liveMargin;
    else if (Math.abs(liveMargin - liveFollow.baselineMargin) > 1e-3) {
      if (layoutChanged) liveFollow.baselineMargin = liveMargin;
      else if (liveFollow.lastRightEdge !== null && Math.abs((now + liveMargin) - liveFollow.lastRightEdge) <= tol) liveFollow.baselineMargin = liveMargin;
      else liveFollow.manual = true;
    }
  }
  if (liveFollow.initialized && liveFollow.lastSpan > 0 && Math.abs(span - liveFollow.lastSpan) > Math.max(0.5, span * 1e-6)) liveFollow.manual = true;
  liveFollow.lastSpan = span;
  if (liveFollow.manual) return 0;
  const pad = tfMs * 0.04;
  if (span < tfMs + pad) { liveFollow.initialized = true; return 0; }
  const end = (Math.floor(now / tfMs) + 1) * tfMs;
  // RTB: the map's own room right of the live edge (two or more lanes of levels, upstream liveShare) is kept as a floor under the candle slot.
  const oneLane = typeof lanes === 'number' && Number.isFinite(lanes) && lanes < 2;
  const share = !oneLane && typeof laneShare === 'number' && Number.isFinite(laneShare) && laneShare > 0 ? Math.min(1, laneShare) : 0;
  // RTB: clear the price tag's own width right of the live candle's slot (phone details S1/S2); one fixed room per candle, so no sliding.
  const room = typeof plotW === 'number' && Number.isFinite(plotW) && plotW > 0 ? modeTagRoomTime(liveRoomPx, plotW, span) : 0;
  const want = Math.max(end + pad + room, now + span * share);
  if (!liveFollow.initialized && liveFollow.lastRightEdge === null && !liveFollow.alignFirst && Math.abs(view.t1 - want) > tol) {
    liveFollow.manual = true;
    liveFollow.initialized = true;
    return 0;
  }
  const shift = want - view.t1;
  if (Math.abs(shift) > 1e-9) { view.t0 += shift; view.t1 += shift; }
  liveFollow.initialized = true;
  liveFollow.lastRightEdge = want;
  liveFollow.alignFirst = true;
  return shift;
}
