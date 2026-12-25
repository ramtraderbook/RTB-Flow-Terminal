import { t } from '../i18n.ts';
import { el, setHidden } from '../dom.ts';
import { DAY } from './candles.ts';
import { dayWords } from './dates.ts';
import type { MacroPage } from './page.ts';

/**
 * Going back: the whole view cut at a day of the past, and let run from there. A slider over all the days, Play at three speeds, and a step of a
 * month either way. What is shown is what the same rules said on that day; the on-chain figures are today's reconstruction of it.
 */
const SPEEDS: readonly (readonly [perSecond: number, label: () => string])[] = [[60, () => t('2 months a second')], [180, () => t('half a year a second')], [540, () => t('a year and a half a second')]];

export class Replay {
  on = false;
  readonly root = el('div', { class: 'replay-bar mc-replay', hidden: true });
  #play = el('button', { type: 'button', class: 'replay-play paused', ariaLabel: t('Play'), tip: t('Play') });
  #slide = el('input', { type: 'range', class: 'mc-slide', min: '60', step: '1', ariaLabel: t('The day where the view cuts off') });
  #speed = el('select', { ariaLabel: t('Speed') });
  #words = el('span', { class: 'replay-time' });
  #frame = 0; #last = 0; #at = 0;

  constructor(private page: MacroPage) {
    SPEEDS.forEach(([, label], i) => this.#speed.append(new Option(label(), String(i)))); this.#speed.value = '1';
    const back = el('button', { type: 'button', textContent: '−1M', tip: t('A month back') }), on = el('button', { type: 'button', textContent: '+1M', tip: t('A month ahead') }), today = el('button', { type: 'button', textContent: t('Today'), tip: t('Back to full history') });
    this.root.append(this.#play, back, this.#slide, on, this.#words, this.#speed, today);
    this.#play.onclick = () => { if (this.#frame) this.#pause(); else this.#run(); };
    back.onclick = () => this.#step(-30); on.onclick = () => this.#step(30); today.onclick = () => this.stop();
    this.#slide.oninput = () => { this.#pause(); this.to(Number(this.#slide.value)); };
  }

  toggle(): void { if (this.on) this.stop(); else this.start(); }
  /** Begin at a day (the one pointed at last, or two years back). */
  start(day = Math.max(60, this.page.allDays.n - 730)): void {
    if (!this.page.allDays.n) return;
    this.on = true; setHidden(this.root, false); this.#slide.max = String(this.page.allDays.n - 1); this.to(day); this.page.bar.sync();
  }
  stop(): void { this.#pause(); if (!this.on) return; this.on = false; setHidden(this.root, true); this.page.setAsOf(null); this.page.bar.sync(); }
  /** Cut the view at a day. */
  to(day: number): void {
    const n = this.page.allDays.n, d = Math.max(60, Math.min(n - 1, Math.round(day))); this.#at = d; if (this.#slide.value !== String(d)) this.#slide.value = String(d);
    this.page.setAsOf(d >= n - 1 ? null : d); this.#words.textContent = dayWords(this.page.allDays.from + d * DAY);
  }
  #step(by: number): void { this.#pause(); this.to(this.#at + by); }
  move(by: number): void { this.#step(by); }
  #pause(): void { if (this.#frame) cancelAnimationFrame(this.#frame); this.#frame = 0; this.#play.classList.add('paused'); this.#play.setAttribute('aria-label', t('Play')); }
  #run(): void {
    if (this.#at >= this.page.allDays.n - 1) this.to(60);
    this.#play.classList.remove('paused'); this.#play.setAttribute('aria-label', t('Pause')); this.#last = performance.now(); let at = this.#at;
    const tick = (now: number): void => {
      const dt = now - this.#last; if (dt < 30) { this.#frame = requestAnimationFrame(tick); return; }
      this.#last = now; at += Math.min(100, dt) / 1000 * SPEEDS[Number(this.#speed.value)]![0]; this.to(at);
      if (this.#at >= this.page.allDays.n - 1) { this.#pause(); return; } this.#frame = requestAnimationFrame(tick);
    };
    this.#frame = requestAnimationFrame(tick);
  }
  place(): void { const c = this.page.chart, foot = `${c.height - c.plotH + 8}px`; if (this.root.style.bottom !== foot) this.root.style.bottom = foot; }
}
