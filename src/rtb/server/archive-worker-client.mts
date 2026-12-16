import { Worker } from 'node:worker_threads';
import type { ArchiveJob, DepthJob, DepthResult, OrderJob, OrderSlice } from './archive-worker.mts';
export type { OrderProjection } from './archive-worker.mts';
type Result = OrderSlice | null | DepthResult;

let worker: Worker | undefined, idle: ReturnType<typeof setTimeout> | undefined;
let tail = Promise.resolve();

/** One decode at a time across live requests. No full-day parsing on the recorder thread. */
export function readArchiveJob(job: OrderJob): Promise<OrderSlice | null>;
export function readArchiveJob(job: DepthJob): Promise<DepthResult>;
export function readArchiveJob(job: ArchiveJob): Promise<Result> {
  const next = tail.then(() => new Promise<Result>((resolve, reject) => {
    clearTimeout(idle);
    const w = worker ??= new Worker(new URL('./archive-worker.mjs', import.meta.url), { resourceLimits: { maxOldGenerationSizeMb: 1536 } });
    w.ref();
    function done(): void {
      w.off('message', message); w.off('error', failed); w.off('exit', exited);
    }
    function failed(error: Error): void {
      done(); worker = undefined; void w.terminate(); reject(error);
    }
    function exited(code: number): void { failed(new Error(`Archive worker exited (${code})`)); }
    function message(result: { data: Result; error?: string }): void {
      done(); w.unref();
      idle = setTimeout(() => { worker = undefined; void w.terminate(); }, 10_000);
      idle.unref();
      if (result.error !== undefined) reject(new Error(result.error)); else resolve(result.data);
    }
    w.once('message', message); w.once('error', failed); w.once('exit', exited);
    try { w.postMessage(job); } catch (error) { failed(error instanceof Error ? error : new Error(String(error))); }
  }));
  tail = next.then(() => {}, () => {});
  return next;
}
