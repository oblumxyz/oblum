import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeFunctionData, encodeFunctionResult, parseAbi, type Hex } from "viem";
import { Busy, askFee, cost, pays } from "./gain";

const MULTI = parseAbi(["struct Call { address target; bool allowFailure; bytes callData; }", "struct Result { bool success; bytes returnData; }", "function aggregate3(Call[] calls) payable returns (Result[])"]);
const a = (n: number) => `0x${n.toString(16).padStart(40, "0")}` as Hex;
const word = (n: bigint) => `0x${n.toString(16).padStart(64, "0")}` as Hex;
const [ME, EXEC, WETH, USDG, NVDA] = [1, 2, 3, 4, 5].map(a);
const terms = { executor: EXEC, weth: WETH, marginBps: 2_000n };

/** A chain where the call changes the relayer's balances by `gain`, whatever the order claims. One USDG unit is worth 1,000 wei. */
const node = (gain: Record<string, bigint>, seen: string[] = []) => async <T,>(method: string, params: unknown[]): Promise<T> => {
  seen.push(method);
  if (method === "eth_estimateGas") return "0xf4240" as T; // 1,000,000
  if (method === "eth_getBlockByNumber") return { baseFeePerGas: "0x895440" } as T; // 9,000,000 wei, 10,000,000 with the tip
  const c = params[0] as { to: string; data: Hex };
  if (c.to === EXEC) return word(BigInt(`0x${c.data.slice(-64)}`) * 1_000n) as T;
  const calls = decodeFunctionData({ abi: MULTI, data: c.data }).args[0];
  const n = (calls.length - 1) / 2;
  return encodeFunctionResult({ abi: MULTI, functionName: "aggregate3", result: calls.map((x, i) => ({ success: true, returnData: i === n ? ("0x" as Hex) : word(500n + (i > n ? (gain[x.target.toLowerCase()] ?? 0n) : 0n)) })) }) as T;
};

test("an order that declares a fee but pays none is refused", async () => {
  assert.equal(await pays(node({}), terms, ME, EXEC, "0x01", [USDG]), false);
});
test("the gain must cover the gas and the margin", async () => {
  // gas 10^13 wei, with 20% margin 1.2 * 10^13 = 12 * 10^9 USDG units
  assert.equal(cost(1_000_000n, 100n, 2_000n), 120_000_000n);
  assert.equal(await pays(node({ [USDG]: 11_999_999_999n }), terms, ME, EXEC, "0x01", [USDG]), false);
  assert.equal(await pays(node({ [USDG]: 12_000_000_000n }), terms, ME, EXEC, "0x01", [USDG]), true);
  assert.equal(await pays(node({ [WETH]: 12_000_000_000_000n }), terms, ME, EXEC, "0x01", [WETH]), true);
});
test("a pair counts both fees, and one token is not counted twice", async () => {
  assert.equal(await pays(node({ [USDG]: 6_000_000_000n, [NVDA]: 6_000_000_000n }), terms, ME, EXEC, "0x01", [USDG, NVDA]), true);
  assert.equal(await pays(node({ [USDG]: 6_000_000_000n }), terms, ME, EXEC, "0x01", [USDG, USDG]), false);
});
test("a call that costs the relayer tokens is refused", async () => {
  assert.equal(await pays(node({ [USDG]: -1n, [NVDA]: 10n ** 15n }), terms, ME, EXEC, "0x01", [USDG, NVDA]), false);
});
test("no price, no order", async () => {
  const broken = async <T,>(m: string, p: unknown[]): Promise<T> => {
    if ((p[0] as { to?: string })?.to === EXEC) throw new Error("stale");
    return node({ [USDG]: 10n ** 15n })<T>(m, p);
  };
  await assert.rejects(pays(broken, terms, ME, EXEC, "0x01", [USDG]));
});
test("the asked fee follows the gas and respects the operator's minimum", async () => {
  const back = async <T,>(m: string, p: unknown[]): Promise<T> => ((p[0] as { to?: string })?.to === EXEC ? (word(192_000n) as T) : node({})<T>(m, p));
  assert.equal(await askFee(back, terms, USDG, 0n), 192_001n);
  assert.equal(await askFee(back, terms, USDG, 500_000n), 500_000n);
});
test("a note is handled once at a time", () => {
  let t = 0;
  const b = new Busy(100, () => t);
  assert.equal(b.take(7n), true);
  assert.equal(b.take(7n), false);
  assert.equal(b.take(8n), true);
  b.free(7n);
  assert.equal(b.take(7n), true);
  t = 101;
  assert.equal(b.take(8n), true);
});
