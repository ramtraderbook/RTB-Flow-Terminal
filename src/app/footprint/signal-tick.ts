// RTB: the one hook the alerts' tick calls for the footprint signals (JD-B-108): every tick, replay included, with errors
// kept to the footprint alerts so the other panels' alerts keep running. The gap state lives here, in our module:
// a gap up to 90 s with ticks going on is a throttled tab (it still judges the candle settled since the last tick, freshness
// extended by that gap); a longer gap is a real sleep (the alerts disarm and only later candles alert). JD-B-104.
/** A gap between alert ticks longer than this is a real sleep (the computer was away for minutes): old candles are missed. */
export const FOOTPRINT_SLEEP_GAP_MS = 90_000;
/** Above this gap and up to FOOTPRINT_SLEEP_GAP_MS, ticks still go on but slower: a throttled tab, not a sleeping computer. */
const FOOTPRINT_THROTTLE_MIN_GAP_MS = 2_500;

interface FootprintAlertsLike {
  tick(now: number, gapMs?: number): void;
  sleep?(): void;
}
const lastTicks = new WeakMap<object, number>();

export function footprintAlertsTick(host: { footprint: FootprintAlertsLike | null }, now: number): void {
  const foot = host.footprint;
  if (!foot) return;
  try {
    const last = lastTicks.get(host);
    const gap = last === undefined ? 0 : Math.max(0, now - last);
    lastTicks.set(host, now);
    if (gap > FOOTPRINT_SLEEP_GAP_MS) {
      if (typeof foot.sleep === 'function') foot.sleep();
      foot.tick(now, 0);
    } else {
      foot.tick(now, gap > FOOTPRINT_THROTTLE_MIN_GAP_MS ? gap : 0);
    }
  } catch (error) { console.error('footprint alert failed', error); }
}
