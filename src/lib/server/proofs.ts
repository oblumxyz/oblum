import "server-only";
import { decodeAbiParameters, decodeFunctionData, encodeFunctionData, type Abi } from "viem";
import { byAddress } from "@/config/assets";
import { CONTRACTS, contractsLive } from "@/config/contracts";
import { COMMITMENT_VERIFIER_ABI, EXECUTOR_ABI, POOL_ABI, VAULT_ABI, WITHDRAW_VERIFIER_ABI } from "@/lib/abi";
import { rpc } from "@/lib/feeds/rpc";
import { big, type Groth16 } from "@/lib/zk/prove";
import { decode, type Ev } from "@/lib/server/events";
import { contextOf } from "@/lib/zk/field";
import runtime from "@/lib/contracts/verifiers.json";

/* Proof checks by the Solidity verifiers themselves, through eth_call. Nothing is sent and nothing is stored. */

export type Kind = "withdraw" | "commitment";
const STAND_IN = "0x00000000000000000000000000000000000b1ab1";

/** Asks the verifier contract. Before the deploy the same code is laid over an empty address for the length of the call. */
export async function checkProof(kind: Kind, proof: Groth16): Promise<{ ok: boolean; where: "deployed" | "code"; verifier: string | null }> {
  const b = big(proof);
  const want = kind === "withdraw" ? 8 : 4;
  if (b.pubSignals.length !== want) throw new Error("shape");
  const data = kind === "withdraw"
    ? encodeFunctionData({ abi: WITHDRAW_VERIFIER_ABI, args: [b.pA, b.pB, b.pC, b.pubSignals as never] })
    : encodeFunctionData({ abi: COMMITMENT_VERIFIER_ABI, args: [b.pA, b.pB, b.pC, b.pubSignals as never] });
  const live = contractsLive();
  const code = kind === "withdraw" ? runtime.WithdrawalVerifier : runtime.CommitmentVerifier;
  const verifier = kind === "withdraw" ? CONTRACTS.withdrawalVerifier : CONTRACTS.commitmentVerifier;
  const raw = live
    ? await rpc<string>("eth_call", [{ to: verifier, data }, "latest"])
    : await rpc<string>("eth_call", [{ to: STAND_IN, data }, "latest", { [STAND_IN]: { code } }]);
  return { ok: BigInt(raw) === 1n, where: live ? "deployed" : "code", verifier: live ? verifier : null };
}

export const HEX_OR_DEC = /^(\d{1,78}|0x[0-9a-fA-F]{1,64})$/;
/** Accepts a proof pasted by a visitor: our own shape or snarkjs output. Returns null when it is neither. */
export function readProof(x: unknown): { kind: Kind; proof: Groth16 } | null {
  const o = x as Partial<Groth16> & { proof?: { pi_a?: string[]; pi_b?: string[][]; pi_c?: string[] }; publicSignals?: string[] };
  let g: Groth16 | null = null;
  const p = o?.proof;
  if (p && Array.isArray(p.pi_a) && Array.isArray(p.pi_b) && Array.isArray(p.pi_c) && Array.isArray(o.publicSignals) && Array.isArray(p.pi_b[0]) && Array.isArray(p.pi_b[1])) {
    g = { pA: [p.pi_a[0], p.pi_a[1]], pB: [[p.pi_b[0][1], p.pi_b[0][0]], [p.pi_b[1][1], p.pi_b[1][0]]], pC: [p.pi_c[0], p.pi_c[1]], pubSignals: o.publicSignals };
  } else if (Array.isArray(o?.pA) && Array.isArray(o?.pB) && Array.isArray(o?.pC) && Array.isArray(o?.pubSignals) && Array.isArray(o.pB[0]) && Array.isArray(o.pB[1])) {
    g = { pA: [o.pA[0], o.pA[1]], pB: [[o.pB[0][0], o.pB[0][1]], [o.pB[1][0], o.pB[1][1]]], pC: [o.pC[0], o.pC[1]], pubSignals: o.pubSignals };
  }
  if (!g) return null;
  const all = [...g.pA, ...g.pB.flat(), ...g.pC, ...g.pubSignals];
  if (!all.every((v) => typeof v === "string" && HEX_OR_DEC.test(v) && BigInt(v) < 1n << 256n)) return null;
  if (g.pubSignals.length !== 8 && g.pubSignals.length !== 4) return null;
  return { kind: g.pubSignals.length === 8 ? "withdraw" : "commitment", proof: g };
}

/* ---------- a transaction, taken apart ---------- */

type Tx = { from: string; to: string | null; input: `0x${string}`; blockNumber: string | null; hash: string };
type Receipt = { status: string; logs: { address: string; topics: string[]; data: string; blockNumber: string; transactionHash: string; logIndex: string }[]; gasUsed: string; blockNumber: string };
type P = { pA: readonly bigint[]; pB: readonly (readonly bigint[])[]; pC: readonly bigint[]; pubSignals: readonly bigint[] };
type W = { processooor: `0x${string}`; data: `0x${string}` };
export type TxCheck = {
  hash: string;
  kind: "swap" | "cross" | "exit" | "ragequit" | "deposit" | "other";
  ok: boolean;
  block: number;
  gasUsed: string;
  sender: string;
  to: string | null;
  proofs: { accepted: boolean; contextBound: boolean | null; spent: string; amount: string; asset: string; proof: Groth16; kind: Kind }[];
  trades: { tokenIn: string; tokenOut: string; amountIn: string; amountOut: string }[];
  /** Whoever the Uniswap pool saw as the caller's account: topics of its Swap events. */
  marketSaw: string[];
};

const SWAP_TOPIC = "0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67"; // Uniswap v3 Swap(address,address,int256,int256,uint160,uint128,int24)
const toG = (p: P): Groth16 => ({ pA: p.pA.map(String) as [string, string], pB: p.pB.map((r) => r.map(String)) as Groth16["pB"], pC: p.pC.map(String) as [string, string], pubSignals: p.pubSignals.map(String) });

export async function checkTx(hash: string): Promise<TxCheck | null> {
  const [tx, rec] = await Promise.all([rpc<Tx | null>("eth_getTransactionByHash", [hash]), rpc<Receipt | null>("eth_getTransactionReceipt", [hash])]);
  if (!tx || !rec) return null;
  const to = tx.to?.toLowerCase() ?? null;
  const evs = rec.logs.map(decode).filter((e): e is Ev => Boolean(e));
  const out: TxCheck = { hash, kind: "other", ok: rec.status === "0x1", block: Number(BigInt(rec.blockNumber)), gasUsed: BigInt(rec.gasUsed).toString(), sender: tx.from, to: tx.to, proofs: [], trades: [], marketSaw: [] };
  const found: { kind: Kind; proof: P; asset: string; w: W | null }[] = [];
  const read = (abi: Abi) => {
    try {
      return decodeFunctionData({ abi, data: tx.input });
    } catch {
      return null;
    }
  };
  type Order = { tokenIn: string; withdrawal: W; proof: P };
  if (to === CONTRACTS.executor.toLowerCase() && to) {
    const c = read(EXECUTOR_ABI as Abi);
    if (c?.functionName === "swap" || c?.functionName === "cross") {
      out.kind = c.functionName;
      for (const o of c.args as Order[]) found.push({ kind: "withdraw", proof: o.proof, asset: o.tokenIn, w: o.withdrawal });
    }
  } else if (to === CONTRACTS.vault.toLowerCase() && to) {
    const c = read(VAULT_ABI as Abi);
    if (c?.functionName === "exit") {
      out.kind = "exit";
      const [asset, w, proof] = c.args as [string, W, P];
      found.push({ kind: "withdraw", proof, asset, w });
    } else if (c?.functionName === "deposit") out.kind = "deposit";
  } else {
    const pool = Object.entries(CONTRACTS.pools).find(([, a]) => a.toLowerCase() === to);
    const c = pool ? read(POOL_ABI as Abi) : null;
    if (pool && c?.functionName === "ragequit") {
      out.kind = "ragequit";
      found.push({ kind: "commitment", proof: (c.args as [P])[0], asset: pool[0], w: null });
    }
  }
  for (const f of found) {
    const g = toG(f.proof);
    const symbol = byAddress(f.asset)?.symbol ?? f.asset;
    let contextBound: boolean | null = null;
    if (f.w && CONTRACTS.pools[symbol]) {
      const raw = await rpc<string>("eth_call", [{ to: CONTRACTS.pools[symbol], data: encodeFunctionData({ abi: POOL_ABI, functionName: "SCOPE" }) }, "latest"]);
      const [scope] = decodeAbiParameters([{ type: "uint256" }], raw as `0x${string}`);
      contextBound = contextOf(f.w, scope) === f.proof.pubSignals[7];
    }
    const { ok } = await checkProof(f.kind, g);
    out.proofs.push({ accepted: ok, contextBound, spent: String(f.proof.pubSignals[1]), amount: String(f.proof.pubSignals[2]), asset: symbol, proof: g, kind: f.kind });
  }
  for (const e of evs) if (e.name === "Swapped" && e.address === CONTRACTS.executor.toLowerCase()) out.trades.push({ tokenIn: byAddress(String(e.args.tokenIn))?.symbol ?? "?", tokenOut: byAddress(String(e.args.tokenOut))?.symbol ?? "?", amountIn: String(e.args.amountIn), amountOut: String(e.args.amountOut) });
  out.marketSaw = [...new Set(rec.logs.filter((l) => l.topics[0] === SWAP_TOPIC).flatMap((l) => l.topics.slice(1, 3).map((t) => `0x${t.slice(26)}`)))];
  return out;
}
