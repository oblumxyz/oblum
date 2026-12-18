import { encodeAbiParameters, encodeFunctionData, decodeFunctionResult, type Abi } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bySymbol } from "@/config/assets";
import { CHAIN } from "@/config/brand";
import { CONTRACTS } from "@/config/contracts";
import { ERC20_ABI, EXECUTOR_ABI, POOL_ABI, VAULT_ABI } from "@/lib/abi";
import { ChainError, prepareTx, read, rpcCall, waitForReceipt } from "@/lib/client";
import { prove } from "@/lib/zk/client";
import { contextOf } from "@/lib/zk/field";
import { changeSecrets, type Note, type PoolEvents } from "@/lib/zk/notes";
import { big, commitmentSignals, withdrawSignals } from "@/lib/zk/prove";
import { pathOf, treeOf } from "@/lib/zk/tree";
import type { EventFeed, PoolFeed } from "@/lib/server/events";

/* Turns what the visitor asked for into a proof and a transaction. Runs in the browser; the server only ever sees public data. */

type Hex = `0x${string}`;
export type Call = { to: Hex; data: Hex };
export type Say = (line: string) => void;
const ZERO = "0x0000000000000000000000000000000000000000" as const;

export const poolEvents = (p: PoolFeed): PoolEvents => ({
  deposits: p.deposits.map((d) => ({ ...d, commitment: BigInt(d.commitment), label: BigInt(d.label), value: BigInt(d.value), precommitment: BigInt(d.precommitment) })),
  spends: p.spends.map((s) => ({ ...s, nullifierHash: BigInt(s.nullifierHash), value: BigInt(s.value), newCommitment: BigInt(s.newCommitment) })),
  ragequits: p.ragequits.map((r) => ({ ...r, commitment: BigInt(r.commitment), label: BigInt(r.label), value: BigInt(r.value) })),
  leaves: p.leaves.map(BigInt),
  swapOutputs: p.swapOutputs.map(BigInt),
});

export async function freshFeed(): Promise<EventFeed> {
  const r = await fetch("/api/events", { cache: "no-store" });
  const b = (await r.json().catch(() => null)) as (EventFeed & { error?: string }) | null;
  if (!r.ok || !b) throw new Error(b?.error ?? "The note list could not be read.");
  return b;
}

/** The two trees, rebuilt here and compared with the roots the contracts hold. A list that was changed cannot pass. */
async function trees(symbol: string) {
  for (let k = 0; ; k++) {
    const feed = await freshFeed();
    const state = treeOf(feed.pools[symbol].leaves.map(BigInt));
    const set = treeOf(feed.labels.map(BigInt));
    const [a, b] = await Promise.all([
      read<bigint>({ to: CONTRACTS.pools[symbol], abi: POOL_ABI as Abi, fn: "currentRoot" }),
      read<bigint>({ to: CONTRACTS.vault, abi: VAULT_ABI as Abi, fn: "labelRoot" }),
    ]);
    if ((state.root ?? 0n) === a && (set.root ?? 0n) === b) return { state, set };
    if (k >= 4) throw new Error("The note list does not match the chain yet. Try again in a moment.");
    await new Promise((r) => setTimeout(r, 2_500));
  }
}

async function spendProof(note: Note, amount: bigint, processooor: Hex, data: Hex, master: bigint, say: Say) {
  say("Reading the note tree");
  const t = await trees(note.asset);
  const withdrawal = { processooor, data };
  const { proof } = await prove(
    "withdraw",
    withdrawSignals({ value: amount, existingValue: note.value, label: note.label, existing: note.secrets, next: changeSecrets(master, note.label, note.step + 1), state: pathOf(t.state, note.commitment), set: pathOf(t.set, note.label), context: contextOf(withdrawal, note.scope) }),
    (s) => say(s === "load" ? "Loading the proving files (21 MB, once)" : "Making the proof in this browser"),
  );
  return { withdrawal, proof: big(proof) };
}

/** Runs the call against the chain first. Returns its raw result, or throws the contract's own reason. */
export async function tryCall(from: string, c: Call): Promise<Hex> {
  return rpcCall<Hex>("eth_call", [{ from, to: c.to, data: c.data }, "latest"]);
}

export type SwapAsk = { note: Note; amount: bigint; out: string; minOut: bigint; path: Hex; precommitment: bigint; exit: Hex; allowCross: boolean; relayer?: Hex; relayFee?: bigint; minutes?: number };
export type Order = { tokenIn: Hex; withdrawal: { processooor: Hex; data: Hex }; proof: ReturnType<typeof big> };

export async function makeSwap(a: SwapAsk, master: bigint, say: Say): Promise<{ order: Order; call: Call }> {
  const tokenOut = bySymbol(a.out)!.address;
  const data = encodeAbiParameters(
    [{ type: "tuple", components: [{ name: "tokenOut", type: "address" }, { name: "minOut", type: "uint256" }, { name: "precommitment", type: "uint256" }, { name: "exitAddress", type: "address" }, { name: "relayer", type: "address" }, { name: "relayFee", type: "uint256" }, { name: "deadline", type: "uint256" }, { name: "path", type: "bytes" }, { name: "allowCross", type: "bool" }] }],
    [{ tokenOut, minOut: a.minOut, precommitment: a.precommitment, exitAddress: a.exit, relayer: a.relayer ?? ZERO, relayFee: a.relayFee ?? 0n, deadline: BigInt(Math.floor(Date.now() / 1000) + (a.minutes ?? 20) * 60), path: a.path, allowCross: a.allowCross }],
  );
  const { withdrawal, proof } = await spendProof(a.note, a.amount, CONTRACTS.executor as Hex, data, master, say);
  const order: Order = { tokenIn: bySymbol(a.note.asset)!.address, withdrawal, proof };
  return { order, call: { to: CONTRACTS.executor as Hex, data: encodeFunctionData({ abi: EXECUTOR_ABI, functionName: "swap", args: [order as never] }) } };
}
export const swapResult = (raw: Hex) => decodeFunctionResult({ abi: EXECUTOR_ABI, functionName: "swap", data: raw });

export async function makeExit(a: { note: Note; amount: bigint; recipient: Hex; unwrap: boolean; relayer?: Hex; relayFee?: bigint }, master: bigint, say: Say) {
  const data = encodeAbiParameters(
    [{ type: "tuple", components: [{ name: "recipient", type: "address" }, { name: "relayer", type: "address" }, { name: "relayFee", type: "uint256" }, { name: "deadline", type: "uint256" }, { name: "unwrap", type: "bool" }] }],
    [{ recipient: a.recipient, relayer: a.relayer ?? ZERO, relayFee: a.relayFee ?? 0n, deadline: BigInt(Math.floor(Date.now() / 1000) + 3_600), unwrap: a.unwrap }],
  );
  const { withdrawal, proof } = await spendProof(a.note, a.amount, CONTRACTS.vault as Hex, data, master, say);
  const asset = bySymbol(a.note.asset)!.address;
  return { order: { tokenIn: asset, withdrawal, proof } as Order, call: { to: CONTRACTS.vault as Hex, data: encodeFunctionData({ abi: VAULT_ABI, functionName: "exit", args: [asset, withdrawal, proof as never] }) } as Call };
}

export async function makeRagequit(note: Note, say: Say): Promise<Call> {
  const { proof } = await prove("commitment", commitmentSignals({ value: note.value, label: note.label, ...note.secrets }), (s) => say(s === "load" ? "Loading the proving files (3 MB, once)" : "Making the proof in this browser"));
  return { to: CONTRACTS.pools[note.asset] as Hex, data: encodeFunctionData({ abi: POOL_ABI, functionName: "ragequit", args: [big(proof) as never] }) };
}

/** Sends from a note's own exit address, signed here with the key derived from the master number. It needs a little ETH there. */
export async function sendFromKey(key: Hex, c: Call): Promise<{ hash: string; ok: boolean }> {
  const acc = privateKeyToAccount(key);
  const fees = await prepareTx({ from: acc.address, to: c.to, data: c.data });
  const nonce = Number(BigInt(await rpcCall<string>("eth_getTransactionCount", [acc.address, "latest"])));
  const raw = await acc.signTransaction({ chainId: CHAIN.id, type: "eip1559", nonce, to: c.to, data: c.data, gas: BigInt(fees.gas), maxFeePerGas: BigInt(fees.maxFeePerGas), maxPriorityFeePerGas: BigInt(fees.maxPriorityFeePerGas) });
  const hash = await rpcCall<string>("eth_sendRawTransaction", [raw]);
  return { hash, ok: (await waitForReceipt(hash)).ok };
}
export const transferCall = (token: Hex, to: Hex, amount: bigint): Call => ({ to: token, data: encodeFunctionData({ abi: ERC20_ABI, functionName: "transfer", args: [to, amount] }) });

/* ---------- relayer ---------- */

export type RelayerInfo = { relayer: Hex; chainId: number; fees: Record<string, string>; crossWindowSec: number };
export async function relayerInfo(url: string): Promise<RelayerInfo | null> {
  try {
    const r = await fetch(`${url}/info`, { cache: "no-store" });
    const b = (await r.json()) as RelayerInfo;
    return r.ok && b.chainId === CHAIN.id && /^0x[0-9a-fA-F]{40}$/.test(b.relayer) ? b : null;
  } catch {
    return null;
  }
}
export async function sendToRelayer(url: string, kind: "swap" | "exit", order: Order, allowCross = false): Promise<string> {
  const r = await fetch(`${url}/order`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind, order, allowCross }, (_, v) => (typeof v === "bigint" ? v.toString() : v)) });
  const b = (await r.json().catch(() => null)) as { tx?: string; error?: string } | null;
  if (!r.ok || !b?.tx) throw new Error(b?.error ?? "The relayer did not take the order. Nothing was spent.");
  return b.tx;
}
export const isRevert = (e: unknown) => e instanceof ChainError && e.final;
