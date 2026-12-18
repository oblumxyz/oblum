import { decodeFunctionData, parseTransaction } from "viem";
import { ASSETS } from "@/config/assets";
import { BRAND, CHAIN, isAddress } from "@/config/brand";
import { CONTRACTS } from "@/config/contracts";
import { ERC20_ABI, ONE_TIME_ABI, POOL_ABI } from "@/lib/abi";

/*
 * Rules for the JSON-RPC relay, kept apart from the route so they can be tested. Every request is priced in units; each network
 * has a budget and the whole site has a ceiling. Only the request shapes the site itself issues pass:
 *   - eth_call / eth_estimateGas to OBLUM's contracts, the assets, their price feeds and Uniswap pools, and the OBLUM token;
 *   - receipts, transactions, blocks (without full transactions), balance, fees, chain id. No logs, no state overrides;
 *   - eth_sendRawTransaction only for what a note's own exit key signs: ragequit at a pool, rescue at a one-time address, and a
 *     plain transfer of one of the assets. Everything else goes out through the visitor's wallet.
 */
export const MAX_CALLS = 20;
export const MAX_GAS = 6_000_000;
export const MAX_BODY = 60_000;
export const MAX_LOCAL_BODY = 400_000;
export const BUDGET = { units: 2_000, windowSec: 600, siteUnits: 40_000 };
const MAX_CALL_DATA = 12_000;

const CALL_KEYS = new Set(["from", "to", "gas", "gasPrice", "maxFeePerGas", "maxPriorityFeePerGas", "value", "data", "nonce", "type", "chainId"]);
const BLOCK_TAG = /^(latest|pending|0x[0-9a-fA-F]{1,16})$/;
const HASH = /^0x[0-9a-fA-F]{64}$/;
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const HEX = /^0x([0-9a-fA-F]{2})*$/;

export const COST: Record<string, number> = {
  eth_call: 2, eth_estimateGas: 3, eth_getTransactionReceipt: 1, eth_getTransactionByHash: 1, eth_blockNumber: 1, eth_getBalance: 1, eth_chainId: 1,
  eth_gasPrice: 1, eth_getBlockByNumber: 1, eth_getTransactionCount: 1, eth_maxPriorityFeePerGas: 1, eth_getCode: 1, eth_sendRawTransaction: 10,
};

const contracts = () => [CONTRACTS.vault, CONTRACTS.executor, CONTRACTS.factory, CONTRACTS.feeRouter, CONTRACTS.timelock, CONTRACTS.withdrawalVerifier, CONTRACTS.commitmentVerifier, ...Object.values(CONTRACTS.pools)].filter(Boolean);
export function readTargets(): Set<string> {
  return new Set([...contracts(), ...ASSETS.flatMap((a) => [a.address, a.feed, a.pool]), isAddress(BRAND.ca) ? BRAND.ca : ""].filter(Boolean).map((a) => a.toLowerCase()));
}

export type Call = { jsonrpc?: string; id?: unknown; method: string; params?: unknown[] };
const gasOf = (g: unknown) => (typeof g === "string" && /^0x[0-9a-fA-F]{1,16}$/.test(g) ? Number(BigInt(g)) : Infinity);

/** Reason a signed transaction is not forwarded, or null. */
export function checkRaw(raw: unknown): string | null {
  if (typeof raw !== "string" || !HEX.test(raw) || raw.length > 6_000) return "Not a signed transaction this relay forwards.";
  try {
    const t = parseTransaction(raw as `0x${string}`);
    const to = t.to?.toLowerCase() ?? "";
    if (t.chainId !== CHAIN.id || (t.value ?? 0n) !== 0n) return "Wrong chain or value.";
    const data = t.data ?? "0x";
    if (Object.values(CONTRACTS.pools).some((p) => p.toLowerCase() === to) && decodeFunctionData({ abi: POOL_ABI, data }).functionName === "ragequit") return null;
    if (ASSETS.some((a) => a.address.toLowerCase() === to) && decodeFunctionData({ abi: ERC20_ABI, data }).functionName === "transfer") return null;
    if (decodeFunctionData({ abi: ONE_TIME_ABI, data }).functionName === "rescue") return null;
  } catch {
    // falls through
  }
  return "Only a ragequit, a rescue or a transfer signed by an exit key is forwarded.";
}

/** Checks a batch and returns its cost in units, or the reason it is refused. `local` allows the owner's deploy page. */
export function checkBatch(calls: Call[], targets = readTargets(), local = false): { units: number } | { error: string } {
  if (calls.length === 0 || calls.length > MAX_CALLS) return { error: `Between 1 and ${MAX_CALLS} calls per request.` };
  let units = 0;
  for (const c of calls) {
    if (!c || typeof c.method !== "string" || !Object.hasOwn(COST, c.method)) return { error: "Method not allowed." };
    if (c.params !== undefined && !Array.isArray(c.params)) return { error: "params must be an array." };
    const params = c.params ?? [];
    units += COST[c.method];
    if (c.method === "eth_call" || c.method === "eth_estimateGas") {
      if (params.length > 2) return { error: "State overrides are not relayed." };
      const tx = params[0] as Record<string, unknown> | undefined;
      if (!tx || typeof tx !== "object") return { error: "A call is needed." };
      for (const k of Object.keys(tx)) if (!CALL_KEYS.has(k)) return { error: "Unsupported call field." };
      const creating = local && tx.to === undefined && c.method === "eth_estimateGas";
      const to = typeof tx.to === "string" ? tx.to.toLowerCase() : "";
      const data = tx.data === undefined ? "0x" : tx.data;
      if (typeof data !== "string" || !HEX.test(data)) return { error: "Bad call data." };
      if (!creating) {
        if (!ADDRESS.test(to)) return { error: "A target address is needed." };
        const rescue = c.method === "eth_estimateGas" && data.startsWith("0x4fdf5d1d") && data.length === 138;
        const plain = c.method === "eth_estimateGas" && data === "0x";
        if (!targets.has(to) && !rescue && !plain) return { error: "Target not served by this relay." };
        if (data.length > MAX_CALL_DATA) return { error: "Call data too large." };
        if (tx.value !== undefined && !plain && gasOf(tx.value) !== 0) return { error: "Value is not relayed." };
        if (tx.gas !== undefined && gasOf(tx.gas) > MAX_GAS) return { error: "Gas above the relay cap." };
      }
      if (tx.from !== undefined && !(typeof tx.from === "string" && ADDRESS.test(tx.from))) return { error: "Bad sender." };
      if (params[1] !== undefined && !(typeof params[1] === "string" && BLOCK_TAG.test(params[1]))) return { error: "Unsupported block tag." };
    }
    if (c.method === "eth_getBlockByNumber" && (params[1] !== false || typeof params[0] !== "string" || !BLOCK_TAG.test(params[0]))) return { error: "Blocks are relayed without full transactions." };
    if ((c.method === "eth_getTransactionReceipt" || c.method === "eth_getTransactionByHash") && !(typeof params[0] === "string" && HASH.test(params[0]))) return { error: "A transaction hash is needed." };
    if (c.method === "eth_sendRawTransaction") {
      if (calls.length !== 1) return { error: "A transaction is sent on its own." };
      const why = checkRaw(params[0]);
      if (why) return { error: why };
    }
  }
  return { units };
}

export type RpcAnswer = { result: unknown } | { error: { code: number; message: string; data?: string } } | { down: true };
export type RelayDeps = {
  /** Charges the caller's budgets; returns the refusal message, or null when allowed. */
  charge: (units: number) => Promise<string | null>;
  one: (method: string, params: unknown[]) => Promise<RpcAnswer>;
  many: (calls: { method: string; params: unknown[] }[]) => Promise<(unknown | null)[]>;
};

/** The relay's whole decision, without I/O of its own: shape and price first, then the budget, and only then the RPC. */
export async function runRelay(body: Call | Call[], deps: RelayDeps, local = false): Promise<{ status: number; body: unknown }> {
  const calls = Array.isArray(body) ? body : [body];
  const checked = checkBatch(calls, undefined, local);
  if ("error" in checked) return { status: 400, body: { error: checked.error } };
  const refused = await deps.charge(checked.units);
  if (refused) return { status: 429, body: { error: refused } };
  if (!Array.isArray(body)) {
    const a = await deps.one(body.method, body.params ?? []);
    if ("down" in a) return { status: 502, body: { error: "The chain could not be reached." } };
    return { status: 200, body: { jsonrpc: "2.0", id: body.id ?? null, ...a } };
  }
  try {
    const results = await deps.many(calls.map((c) => ({ method: c.method, params: c.params ?? [] })));
    return { status: 200, body: calls.map((c, i) => (results[i] === null ? { jsonrpc: "2.0", id: c.id ?? null, error: { code: -32000, message: "RPC refused the request" } } : { jsonrpc: "2.0", id: c.id ?? null, result: results[i] })) };
  } catch {
    return { status: 502, body: { error: "The chain could not be reached." } };
  }
}
