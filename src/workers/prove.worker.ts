import { groth16 } from "snarkjs";
import { ZK_FILES, toSolidity, type Circuit } from "@/lib/zk/prove";

/*
 * Makes proofs off the main thread. Inputs arrive by postMessage from this tab and go nowhere else; the only network traffic is
 * the download of the circuit files from this site, refused if their sha256 is not the one written in the code.
 */
type Ask = { id: number; circuit: Circuit; signals: Record<string, bigint | bigint[]> };
const cache = new Map<string, Promise<Uint8Array>>();

async function file(f: { path: string; sha256: string }): Promise<Uint8Array> {
  const res = await fetch(new URL(f.path, self.location.origin));
  if (!res.ok) throw new Error(`Could not load ${f.path}.`);
  const buf = await res.arrayBuffer();
  const sum = [...new Uint8Array(await crypto.subtle.digest("SHA-256", buf))].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (sum !== f.sha256) throw new Error(`${f.path} is not the expected file, so no proof was made.`);
  return new Uint8Array(buf);
}
function load(f: { path: string; sha256: string }) {
  let p = cache.get(f.path);
  if (!p) {
    p = file(f);
    cache.set(f.path, p);
    p.catch(() => cache.delete(f.path));
  }
  return p;
}

self.onmessage = async (e: MessageEvent<Ask>) => {
  const { id, circuit, signals } = e.data;
  try {
    self.postMessage({ id, stage: "load" });
    const [wasm, zkey] = await Promise.all([load(ZK_FILES[circuit].wasm), load(ZK_FILES[circuit].zkey)]);
    self.postMessage({ id, stage: "prove" });
    const t = performance.now();
    const raw = await groth16.fullProve(signals, wasm, zkey, undefined, undefined, { singleThread: true });
    self.postMessage({ id, done: toSolidity(raw), ms: Math.round(performance.now() - t) });
  } catch (err) {
    self.postMessage({ id, error: err instanceof Error ? err.message : "The proof could not be made." });
  }
};
