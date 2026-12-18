import { decodeFunctionResult, encodeFunctionData, parseAbi, type Hex } from "viem";
import { ERC20_ABI } from "@/lib/abi";
import { PRIORITY_FEE_WEI } from "@/lib/txfees";

/*
 * What a relayer really earns from an order. The fee written in an order is a claim; this runs the exact call and reads the relayer's
 * own balances before and after it, in one read, then compares the difference with the gas. No key and no state here.
 */
type Rpc = <T>(method: string, params: unknown[]) => Promise<T>;

const MULTICALL = "0xcA11bde05977b3631167028862bE2a173976CA11" as const;
const MULTI = parseAbi(["struct Call { address target; bool allowFailure; bytes callData; }", "struct Result { bool success; bytes returnData; }", "function aggregate3(Call[] calls) payable returns (Result[])"]);
const QUOTE = parseAbi(["function quote(address tokenIn, address tokenOut, uint256 amount) view returns (uint256)"]);

const balance = (token: Hex, who: Hex) => ({ target: token, allowFailure: false, callData: encodeFunctionData({ abi: ERC20_ABI, functionName: "balanceOf", args: [who] }) });

/** Balance change of `me` in each token caused by the call. */
export async function gains(rpc: Rpc, me: Hex, to: Hex, data: Hex, tokens: Hex[]): Promise<bigint[]> {
  const around = tokens.map((t) => balance(t, me));
  const raw = await rpc<Hex>("eth_call", [{ from: me, to: MULTICALL, data: encodeFunctionData({ abi: MULTI, functionName: "aggregate3", args: [[...around, { target: to, allowFailure: false, callData: data }, ...around]] }) }, "latest"]);
  const r = decodeFunctionResult({ abi: MULTI, functionName: "aggregate3", data: raw });
  return tokens.map((_, i) => BigInt(r[tokens.length + 1 + i].returnData) - BigInt(r[i].returnData));
}

export const cost = (gas: bigint, price: bigint, marginBps: bigint) => (gas * price * (10_000n + marginBps) + 9_999n) / 10_000n;

export type Terms = { executor: Hex; weth: Hex; marginBps: bigint };
const worth = async (rpc: Rpc, t: Terms, from: Hex, to: Hex, amount: bigint) => {
  if (amount === 0n || from.toLowerCase() === to.toLowerCase()) return amount;
  return BigInt(await rpc<Hex>("eth_call", [{ to: t.executor, data: encodeFunctionData({ abi: QUOTE, functionName: "quote", args: [from, to, amount] }) }, "latest"]));
};

/** What one unit of gas costs the relayer now: the base fee plus the tip its transactions carry. */
const gasPrice = async (rpc: Rpc) => BigInt((await rpc<{ baseFeePerGas: string }>("eth_getBlockByNumber", ["latest", false])).baseFeePerGas) + PRIORITY_FEE_WEI;

/** True when the measured gain, at the Chainlink prices, covers the gas of this very call plus the margin. Throws when it cannot know. */
export async function pays(rpc: Rpc, t: Terms, me: Hex, to: Hex, data: Hex, tokens: Hex[]): Promise<boolean> {
  const list = [...new Set(tokens.map((x) => x.toLowerCase()))] as Hex[];
  const [won, gas, price] = await Promise.all([gains(rpc, me, to, data, list), rpc<Hex>("eth_estimateGas", [{ from: me, to, data }]), gasPrice(rpc)]);
  if (won.some((g) => g < 0n)) return false;
  const each = await Promise.all(won.map((g, i) => worth(rpc, t, list[i], t.weth, g)));
  return each.reduce((s, x) => s + x, 0n) >= cost(BigInt(gas), price, t.marginBps);
}

/** Gas a fee has to cover, rounded up from the runs on a fork (a swap about 1.1 million, an exit less). */
export const TYPICAL_GAS = 1_600_000n;
/** The fee to ask for one asset: what the gas costs now with the margin, never below the operator's own minimum. */
export async function askFee(rpc: Rpc, t: Terms, token: Hex, least: bigint): Promise<bigint> {
  const price = await gasPrice(rpc);
  const need = (await worth(rpc, t, t.weth, token, cost(TYPICAL_GAS, price, t.marginBps))) + 1n;
  return need > least ? need : least;
}

/** One order at a time per note: the same proof sent many times at once would pass every check and fail, at the relayer's cost, but one. */
export class Busy {
  private held = new Map<string, number>();
  constructor(private ms = 600_000, private now = Date.now) {}
  take(nullifier: bigint): boolean {
    const at = this.now();
    for (const [k, until] of this.held) if (until <= at) this.held.delete(k);
    const k = nullifier.toString();
    if (this.held.has(k)) return false;
    this.held.set(k, at + this.ms);
    return true;
  }
  free(nullifier: bigint) {
    this.held.delete(nullifier.toString());
  }
}
