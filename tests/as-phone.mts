// A phone's page for a test: the arrangement `startDevice` finds on a touch screen of this size, and a computer's again afterwards.
import { startDevice } from '../src/app/device.ts';
import { FakePage } from './fake-dom.mts';

export function asPhone(run: () => void, width = 390, height = 844): void {
  const done = new FakePage().install(), g = globalThis as Record<string, unknown>, names = ['innerWidth', 'innerHeight', 'matchMedia', 'screen', 'window'] as const;
  const was = names.map(n => Object.getOwnPropertyDescriptor(g, n)), put = (n: string, value: unknown): void => { Object.defineProperty(g, n, { value, configurable: true, writable: true }); };
  const size = (w: number, h: number, touch: boolean): void => { put('innerWidth', w); put('innerHeight', h); put('matchMedia', () => ({ matches: touch, addEventListener: () => {} })); };
  put('screen', {}); put('window', { addEventListener: () => {}, setTimeout, clearTimeout });
  try { size(width, height, true); startDevice(); run(); }
  finally { size(1600, 900, false); startDevice(); names.forEach((n, i) => { const d = was[i]; if (d) Object.defineProperty(g, n, d); else delete g[n]; }); done(); }
}
