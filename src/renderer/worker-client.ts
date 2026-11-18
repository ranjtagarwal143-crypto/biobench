/**
 * Worker RPC client. Each call runs in a fresh dedicated worker so that cancelling terminates it;
 * falls back to running inline when workers are unavailable.
 */
import type { ProgressFn } from '../core/types.ts';
import type { WorkerClient } from './contracts.ts';
import { WORKER_FNS } from './worker-fns.ts';

export class WorkerRpc implements WorkerClient {
  private url: string;
  private workersOk = true;
  constructor(url = 'worker.js') { this.url = url; }

  call<T = unknown>(fn: string, args: unknown[], opts: { onProgress?: ProgressFn; signal?: AbortSignal } = {}): Promise<T> {
    if (this.workersOk) {
      try {
        return this.callWorker<T>(fn, args, opts);
      } catch {
        this.workersOk = false;
      }
    }
    return this.callInline<T>(fn, args, opts);
  }

  private callWorker<T>(fn: string, args: unknown[], opts: { onProgress?: ProgressFn; signal?: AbortSignal }): Promise<T> {
    const w = new Worker(this.url);
    return new Promise<T>((resolve, reject) => {
      const done = () => { w.terminate(); opts.signal?.removeEventListener('abort', onAbort); };
      const onAbort = () => { done(); reject(new Error('已取消')); };
      opts.signal?.addEventListener('abort', onAbort);
      w.onmessage = (e: MessageEvent<{ id: number; progress?: number; message?: string; result?: T; error?: string }>) => {
        const m = e.data;
        if (m.progress !== undefined) { opts.onProgress?.(m.progress, m.message); return; }
        done();
        if (m.error !== undefined) reject(new Error(m.error)); else resolve(m.result as T);
      };
      w.onerror = ev => {
        done();
        ev.preventDefault();
        // worker could not start: run inline instead
        this.workersOk = false;
        this.callInline<T>(fn, args, opts).then(resolve, reject);
      };
      w.postMessage({ id: 1, fn, args });
    });
  }

  private async callInline<T>(fn: string, args: unknown[], opts: { onProgress?: ProgressFn; signal?: AbortSignal }): Promise<T> {
    const f = WORKER_FNS[fn];
    if (!f) throw new Error(`未知的后台函数 ${fn}`);
    await new Promise(r => setTimeout(r, 30));
    if (opts.signal?.aborted) throw new Error('已取消');
    return f(args, (x, m) => opts.onProgress?.(x, m)) as T;
  }
}
