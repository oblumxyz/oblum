#!/usr/bin/env node
// Checks an OBLUM deployment against this repository, using only the chain:
//   node scripts/verify-deployment.mjs [--config addresses.json]     (default: DEPLOYED in src/config/contracts.ts)
// For every contract: its runtime code is what this repository's creation code (src/lib/contracts/creation.json, sha256 printed)
// produces with the constructor arguments read from the contracts themselves (run as eth_call, nothing is sent). Then the wiring:
// roles, pools, verifiers, processors, limits' presence, the six-hour delay, and that the deployer has no power left.
// RPC: VERIFY_RPC_URL if set (any URL), otherwise the official Robinhood Chain RPC resolved over DNS-over-HTTPS.
// Exit code 0 only when every check passes.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { decodeFunctionResult, encodeAbiParameters, encodeFunctionData, keccak256, parseAbi, toHex } from "viem";
import { rpc as rhRpc } from "./rhrpc.mjs";

const at = process.argv.indexOf("--config");
const URL_ = process.env.VERIFY_RPC_URL;
const rpc = URL_
  ? async (method, params = []) => {
      const r = await fetch(URL_, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }).then((x) => x.json());
      if (r.error) throw new Error("RPC refused the request");
      return r.result;
    }
  : rhRpc;
const root = new URL("../", import.meta.url);
const code = JSON.parse(readFileSync(new URL("src/lib/contracts/creation.json", root)));
function fromConfig() {
  const src = readFileSync(new URL("src/config/contracts.ts", root), "utf8");
  const body = src.slice(src.indexOf("export const DEPLOYED"), src.indexOf("};", src.indexOf("export const DEPLOYED")));
  const pick = (k) => body.match(new RegExp(`\\b${k}: "(0x[0-9a-fA-F]{40})"`))?.[1] ?? "";
  return { ...Object.fromEntries(["timelock", "feeRouter", "vault", "withdrawalVerifier", "commitmentVerifier", "executor", "factory"].map((k) => [k, pick(k)])), pools: Object.fromEntries([...body.matchAll(/\b([A-Z]{4}): "(0x[0-9a-fA-F]{40})"/g)].map((m) => [m[1], m[2]])) };
}
const C = at > 0 ? JSON.parse(readFileSync(process.argv[at + 1], "utf8")) : fromConfig();
if (!C.vault) {
  console.error("No addresses yet: src/config/contracts.ts is empty. Pass --config <file> to check another deployment.");
  process.exit(2);
}
const assets = [...readFileSync(new URL("src/config/assets.ts", root), "utf8").matchAll(/symbol: "(\w+)".*?address: ("0x[0-9a-fA-F]{40}"|USDG|WETH).*?stock: (true|false), feed: "(0x[0-9a-fA-F]{40})".*?pool: "(0x[0-9a-fA-F]{40})?"/g)].map((m) => ({ symbol: m[1], address: { USDG: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168", WETH: "0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73" }[m[2]] ?? m[2].slice(1, -1), stock: m[3] === "true", feed: m[4], pool: m[5] ?? "0x0000000000000000000000000000000000000000" }));
const ROUTER = "0xCaf681a66D020601342297493863E78C959E5cb2", WETH = "0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73";

let fails = 0;
const check = (name, cond, detail = "") => {
  if (!cond) fails++;
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${detail ? `  (${detail})` : ""}`);
};
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
const get = async (to, sig, args = []) => {
  const abi = parseAbi([`function ${sig}`]);
  return decodeFunctionResult({ abi, data: await rpc("eth_call", [{ to, data: encodeFunctionData({ abi, args }) }, "latest"]) });
};
const A = { type: "address" };
const enc = (types, v) => encodeAbiParameters(types, v).slice(2);
async function matches(name, address, args = "", from) {
  const creation = code[name] + args;
  const want = await rpc("eth_call", [{ ...(from ? { from } : {}), data: creation, gas: "0x1c9c380" }, "latest"]);
  const have = await rpc("eth_getCode", [address, "latest"]);
  check(`${name} at ${address} runs this repository's code`, have !== "0x" && same(want, have), `${have.length / 2 - 1} bytes`);
}
/** A pool's and a one-time address's code contain their own address or scope, so those bytes are compared with the immutables masked. */
async function matchesMasked(name, address, args, immutables) {
  const want = await rpc("eth_call", [{ data: code[name] + args, gas: "0x1c9c380" }, "latest"]);
  const have = await rpc("eth_getCode", [address, "latest"]);
  let diff = 0;
  if (want.length === have.length) for (let i = 2; i < want.length; i += 2) if (want.slice(i, i + 2) !== have.slice(i, i + 2)) diff++;
  const places = (have.match(new RegExp(immutables.map((x) => BigInt(x).toString(16).padStart(64, "0")).join("|"), "gi")) ?? []).length;
  check(`${name} at ${address} runs this repository's code`, want.length === have.length && diff <= places * 32 && places > 0, `${diff} bytes differ, all inside ${places} copies of its own scope`);
}

for (const [n, hex] of Object.entries(code)) console.log(`     ${n} creation code sha256 ${createHash("sha256").update(Buffer.from(hex.slice(2), "hex")).digest("hex")}`);
check("chain id is 4663", Number(BigInt(await rpc("eth_chainId"))) === 4663);
const deployer = await get(C.vault, "DEPLOYER() view returns (address)");
const publisher = await get(C.vault, "publisher() view returns (address)");
const insurance = await get(C.feeRouter, "INSURANCE() view returns (address)");
const treasury = await get(C.feeRouter, "TREASURY() view returns (address)");
console.log(`     deployer ${deployer}\n     publisher ${publisher}\n     insurance ${insurance}\n     treasury ${treasury}`);

await matches("OblumFeeRouter", C.feeRouter, enc([A, A, A], [C.timelock, insurance, treasury]));
await matches("OblumVault", C.vault, enc([A, A, A, A], [C.timelock, C.feeRouter, WETH, publisher]), deployer);
await matches("WithdrawalVerifier", C.withdrawalVerifier);
await matches("CommitmentVerifier", C.commitmentVerifier);
await matches("OblumOneTimeFactory", C.factory, enc([A], [C.vault]));
const tl = await rpc("eth_getCode", [C.timelock, "latest"]);
check("OblumTimelock runs this repository's code", same(await rpc("eth_call", [{ data: code.OblumTimelock + enc([A], [deployer]), gas: "0x1c9c380" }, "latest"]), tl), `${tl.length / 2 - 1} bytes`);
const FEEDS = { type: "tuple[]", components: [{ name: "token", ...A }, { name: "feed", ...A }, { name: "maxAge", type: "uint32" }, { name: "stock", type: "bool" }, { name: "crossMaxAge", type: "uint32" }, { name: "twapPool", ...A }] };
await matches("OblumExecutor", C.executor, enc([A, A, A, A, FEEDS], [C.vault, C.feeRouter, C.timelock, ROUTER, assets.map((a) => ({ token: a.address, feed: a.feed, maxAge: 90000, stock: a.stock, crossMaxAge: a.symbol === "USDG" ? 90000 : 3600, twapPool: a.pool }))]));

check("the vault names the timelock and the fee router", same(await get(C.vault, "TIMELOCK() view returns (address)"), C.timelock) && same(await get(C.vault, "FEE_ROUTER() view returns (address)"), C.feeRouter));
check("the vault was launched, so its deployer has no power left", await get(C.vault, "launched() view returns (bool)"));
check("the executor may process private orders", await get(C.vault, "isProcessor(address) view returns (bool)", [C.executor]));
check("the deployer is not a processor", !(await get(C.vault, "isProcessor(address) view returns (bool)", [deployer])));
check("the vault has as many assets as the site", Number(await get(C.vault, "assetCount() view returns (uint256)")) === assets.length);
check("changes wait six hours", Number(await get(C.timelock, "getMinDelay() view returns (uint256)")) === 21600);
const admin = `0x${"0".repeat(64)}`;
const role = "hasRole(bytes32,address) view returns (bool)";
check("the deployer is not the timelock's admin", !(await get(C.timelock, role, [admin, deployer])));
check("anyone may carry out a change that has waited", await get(C.timelock, role, [keccak256(toHex("EXECUTOR_ROLE")), "0x0000000000000000000000000000000000000000"]));
for (const a of assets) {
  const p = C.pools[a.symbol];
  const [pool, min, max, cap] = await get(C.vault, "assetConfig(address) view returns (address, uint256, uint256, uint256)", [a.address]);
  check(`${a.symbol}: the vault uses the pool named here`, same(pool, p), `min ${min}, max ${max}, cap ${cap}`);
  const scope = await get(p, "SCOPE() view returns (uint256)");
  await matchesMasked("OblumPool", p, enc([A, A, A, A], [C.vault, C.withdrawalVerifier, C.commitmentVerifier, a.address]), [scope]);
  check(`${a.symbol}: pool wiring`, same(await get(p, "ASSET() view returns (address)"), a.address) && same(await get(p, "ENTRYPOINT() view returns (address)"), C.vault) && same(await get(p, "WITHDRAWAL_VERIFIER() view returns (address)"), C.withdrawalVerifier) && same(await get(p, "RAGEQUIT_VERIFIER() view returns (address)"), C.commitmentVerifier));
  const f = await get(C.executor, "feeds(address) view returns (address, uint32, uint8, uint8, bool, uint32, address)", [a.address]);
  check(`${a.symbol}: feed and average-price pool`, same(f[0], a.feed) && same(f[6], a.pool), f[0]);
}
console.log(fails ? `${fails} check(s) FAILED` : "Every check passed");
process.exit(fails ? 1 : 0);
