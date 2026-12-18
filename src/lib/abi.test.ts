import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { toEventSelector, toFunctionSelector, type Abi, type AbiEvent, type AbiFunction } from "viem";
import { COMMITMENT_VERIFIER_ABI, EXECUTOR_ABI, FACTORY_ABI, FEE_ABI, ONE_TIME_ABI, POOL_ABI, TIMELOCK_ABI, VAULT_ABI, WITHDRAW_VERIFIER_ABI } from "./abi";

const out = (f: string, n: string) => new URL(`../../contracts/out/${f}.sol/${n}.json`, import.meta.url);
const key = (x: Abi[number]) => (x.type === "function" ? toFunctionSelector(x as AbiFunction) : x.type === "event" ? toEventSelector(x as AbiEvent) + (x as AbiEvent).inputs.map((i) => (i.indexed ? 1 : 0)).join("") : x.type === "error" ? `e:${(x as { name: string }).name}` : "");
const outs = (x: Abi[number]) => (x.type === "function" ? JSON.stringify((x as AbiFunction).outputs.map((o) => o.type)) : "");

const PAIRS: [string, string, Abi][] = [
  ["OblumVault", "OblumVault", VAULT_ABI], ["OblumPool", "OblumPool", POOL_ABI], ["OblumExecutor", "OblumExecutor", EXECUTOR_ABI], ["OblumOneTimeFactory", "OblumOneTimeFactory", FACTORY_ABI],
  ["OblumOneTimeFactory", "OblumOneTime", ONE_TIME_ABI], ["OblumFeeRouter", "OblumFeeRouter", FEE_ABI], ["OblumTimelock", "OblumTimelock", TIMELOCK_ABI], ["WithdrawalVerifier", "WithdrawalVerifier", WITHDRAW_VERIFIER_ABI], ["CommitmentVerifier", "CommitmentVerifier", COMMITMENT_VERIFIER_ABI],
];
// The forge build is not part of a fresh checkout; run `forge build` in contracts/ first to get this check.
test("every entry of the site's ABIs exists in the compiled contracts", { skip: !existsSync(out("OblumVault", "OblumVault")) }, () => {
  for (const [f, n, abi] of PAIRS) {
    const built = new Map((JSON.parse(readFileSync(out(f, n), "utf8")).abi as Abi).map((x) => [key(x), outs(x)]));
    for (const x of abi) {
      const name = `${n}.${(x as { name?: string }).name}`;
      assert.ok(built.has(key(x)), name);
      assert.equal(outs(x), built.get(key(x)), `${name} outputs`);
    }
  }
});
