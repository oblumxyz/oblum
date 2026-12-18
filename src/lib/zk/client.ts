import type { Circuit, Groth16 } from "./prove";

/* Talks to the proving worker. One worker per tab, started on the first proof. */
type Reply = { id: number; stage?: "load" | "prove"; done?: Groth16; ms?: number; error?: string };
type Wait = { ok: (v: { proof: Groth16; ms: number }) => void; no: (e: Error) => void; stage?: (s: "load" | "prove") => void };
let worker: Worker | null = null;
let seq = 0;
const waits = new Map<number, Wait>();

function start(): Worker {
  if (worker) return worker;
  const w = new Worker(new URL("../../workers/prove.worker.ts", import.meta.url), { type: "module" });
  w.onmessage = (e: MessageEvent<Reply>) => {
    const r = e.data;
    const wait = waits.get(r.id);
    if (!wait) return;
    if (r.stage) return wait.stage?.(r.stage);
    waits.delete(r.id);
    if (r.done) wait.ok({ proof: r.done, ms: r.ms ?? 0 });
    else wait.no(new Error(/assert|constraint/i.test(r.error ?? "") ? "The note data does not fit together, so no proof exists for it. Refresh your notes." : (r.error ?? "The proof could not be made.")));
  };
  w.onerror = () => {
    for (const x of waits.values()) x.no(new Error("The proving worker stopped. Reload the page and try again."));
    waits.clear();
    worker = null;
  };
  worker = w;
  return w;
}

export function prove(circuit: Circuit, signals: Record<string, bigint | bigint[]>, stage?: Wait["stage"]): Promise<{ proof: Groth16; ms: number }> {
  return new Promise((ok, no) => {
    const id = ++seq;
    waits.set(id, { ok, no, stage });
    start().postMessage({ id, circuit, signals });
  });
}
