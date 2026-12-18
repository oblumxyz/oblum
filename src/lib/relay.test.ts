import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeFunctionData } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { ASSETS } from "@/config/assets";
import { ERC20_ABI, ONE_TIME_ABI } from "@/lib/abi";
import { checkBatch, checkRaw, runRelay } from "./relay";

const A = ASSETS[0].address;
const DEAD = "0x000000000000000000000000000000000000dEaD";
const call = (to: string, data = "0x", extra: Record<string, unknown> = {}) => ({ method: "eth_call", params: [{ to, data, ...extra }, "latest"] });

test("only the site's own targets and shapes pass", () => {
  assert.ok("units" in checkBatch([call(A, "0x18160ddd")]));
  assert.ok("units" in checkBatch([call(ASSETS[2].feed, "0xfeaf968c")]));
  assert.ok("error" in checkBatch([call(DEAD, "0x18160ddd")]));
  assert.ok("error" in checkBatch([{ method: "eth_call", params: [{ to: A, data: "0x" }, "latest", { [A]: { code: "0x00" } }] }]));
  assert.ok("error" in checkBatch([call(A, "0x00", { TO: A })]));
  assert.ok("error" in checkBatch([call(A, "0x00", { value: "0x1" })]));
  assert.ok("error" in checkBatch([call(A, "0x00", { gas: "0xffffffff" })]));
  assert.ok("error" in checkBatch([{ method: "eth_getLogs", params: [{}] }]));
  assert.ok("error" in checkBatch([{ method: "eth_getBlockByNumber", params: ["latest", true] }]));
  assert.ok("error" in checkBatch([{ method: "eth_getTransactionReceipt", params: ["0x12"] }]));
  assert.ok("error" in checkBatch(Array.from({ length: 21 }, () => call(A))));
});

test("contract creation is estimated for the local deploy page only", () => {
  const create = [{ method: "eth_estimateGas", params: [{ from: DEAD, data: "0x6000" }] }];
  assert.ok("error" in checkBatch(create));
  assert.ok("units" in checkBatch(create, undefined, true));
});

test("a signed transaction is forwarded only for an exit key's three actions", async () => {
  const acc = privateKeyToAccount(`0x${"11".repeat(32)}`);
  const sign = (o: object) => acc.signTransaction({ chainId: 4663, nonce: 0, gas: 100_000n, maxFeePerGas: 1n, maxPriorityFeePerGas: 1n, type: "eip1559", ...o } as never);
  const transfer = encodeFunctionData({ abi: ERC20_ABI, functionName: "transfer", args: [DEAD, 1n] });
  assert.equal(checkRaw(await sign({ to: A, data: transfer })), null);
  assert.equal(checkRaw(await sign({ to: DEAD, data: encodeFunctionData({ abi: ONE_TIME_ABI, functionName: "rescue", args: [A, DEAD] }) })), null);
  assert.ok(checkRaw(await sign({ to: DEAD, data: transfer })));
  assert.ok(checkRaw(await sign({ to: A, data: transfer, chainId: 1 })));
  assert.ok(checkRaw(await sign({ to: A, value: 5n })));
  assert.ok(checkRaw(await sign({ to: A, data: encodeFunctionData({ abi: ERC20_ABI, functionName: "approve", args: [DEAD, 1n] }) })));
  assert.ok(checkRaw("0x1234"));
});

test("a refused or over-budget request never reaches the chain", async () => {
  let reached = 0;
  const deps = { charge: async () => "slow down", one: async () => (reached++, { result: 1 }), many: async () => (reached++, []) };
  assert.equal((await runRelay(call(DEAD), deps)).status, 400);
  assert.equal((await runRelay(call(A), deps)).status, 429);
  assert.equal(reached, 0);
});
