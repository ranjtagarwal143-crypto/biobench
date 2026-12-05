/**
 * Web Worker entry: runs WORKER_FNS by name and reports progress.
 */
import { WORKER_FNS } from './worker-fns.ts';

interface Req { id: number; fn: string; args: unknown[] }

const ctx = self as unknown as { postMessage(m: unknown): void; onmessage: ((e: MessageEvent<Req>) => void) | null };

ctx.onmessage = (e: MessageEvent<Req>) => {
  const { id, fn, args } = e.data;
  const f = WORKER_FNS[fn];
  if (!f) { ctx.postMessage({ id, error: `未知的后台函数 ${fn}` }); return; }
  let last = 0;
  try {
    const result = f(args, (fraction, message) => {
      const now = Date.now();
      if (now - last > 80 || fraction >= 1) { last = now; ctx.postMessage({ id, progress: fraction, message }); }
    });
    ctx.postMessage({ id, result });
  } catch (err) {
    ctx.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};
