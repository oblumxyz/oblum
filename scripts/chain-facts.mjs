#!/usr/bin/env node
// Reads the assets OBLUM can hold from Robinhood Chain: official stock tokens (beacon + factory), Chainlink feeds and the
// Uniswap v3 pools with their balances. Prints JSON. Read only.   node scripts/chain-facts.mjs
import { encodeFunctionData, decodeFunctionResult, parseAbi, getAddress, keccak256 } from "viem";
import { rpc } from "./rhrpc.mjs";

const MC3 = "0xcA11bde05977b3631167028862bE2a173976CA11";
const mc = parseAbi(["function aggregate3((address target,bool allowFailure,bytes callData)[]) payable returns ((bool success,bytes returnData)[])"]);
const abi = parseAbi([
  "function symbol() view returns (string)", "function name() view returns (string)", "function decimals() view returns (uint8)",
  "function totalSupply() view returns (uint256)", "function balanceOf(address) view returns (uint256)", "function uiMultiplier() view returns (uint256)",
  "function factory() view returns (address)", "function WETH9() view returns (address)",
  "function getPool(address,address,uint24) view returns (address)", "function liquidity() view returns (uint128)",
  "function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)", "function description() view returns (string)",
]);
export async function many(calls) {
  const out = [];
  for (let i = 0; i < calls.length; i += 120) {
    const part = calls.slice(i, i + 120);
    const data = encodeFunctionData({ abi: mc, functionName: "aggregate3", args: [part.map((c) => ({ target: c.to.toLowerCase(), allowFailure: true, callData: encodeFunctionData({ abi, functionName: c.fn, args: c.args ?? [] }) }))] });
    const raw = await rpc("eth_call", [{ to: MC3, data }, "latest"]);
    const res = decodeFunctionResult({ abi: mc, functionName: "aggregate3", data: raw });
    res.forEach((r, k) => { try { out.push(r.success ? decodeFunctionResult({ abi, functionName: part[k].fn, data: r.returnData }) : null); } catch { out.push(null); } });
  }
  return out;
}
const ROUTER = (process.argv[2] ?? "0xcaf681a66d020601342297493863e78c959e5cb2").toLowerCase();
const USDG = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168";
const [factory, weth] = await many([{ to: ROUTER, fn: "factory" }, { to: ROUTER, fn: "WETH9" }]);
const FACTORY = "0x4783c67b63de2b358ac5951a7d41f47a38f3c046";
const head = Number(await rpc("eth_blockNumber"));
const logs = await rpc("eth_getLogs", [{ address: FACTORY, topics: ["0xd9b0c6a1c0de228715ad0fa09f3259686ee84f8cc675e03ef7e47a9cdafa76d6"], fromBlock: "0x0", toBlock: "latest" }]).catch(async () => {
  let all = []; for (let f = 0; f <= head; f += 10_000_000) all = all.concat(await rpc("eth_getLogs", [{ address: FACTORY, topics: ["0xd9b0c6a1c0de228715ad0fa09f3259686ee84f8cc675e03ef7e47a9cdafa76d6"], fromBlock: "0x" + f.toString(16), toBlock: "0x" + Math.min(head, f + 9_999_999).toString(16) }])); return all; });
const tokens = logs.map((l) => getAddress("0x" + l.data.slice(26, 66)));
const meta = await many(tokens.flatMap((t) => [{ to: t, fn: "symbol" }, { to: t, fn: "decimals" }, { to: t, fn: "totalSupply" }, { to: t, fn: "uiMultiplier" }]));
const T = tokens.map((t, i) => ({ t, sym: meta[i * 4], dec: meta[i * 4 + 1], sup: meta[i * 4 + 2], mul: meta[i * 4 + 3] })).filter((x) => x.sup > 0n);
T.push({ t: weth, sym: "WETH", dec: 18, sup: 1n, mul: null });
const fees = [100, 500, 3000, 10000];
const pools = await many(T.flatMap((x) => fees.map((f) => ({ to: factory, fn: "getPool", args: [x.t, USDG, f] }))));
const rows = []; T.forEach((x, i) => fees.forEach((f, k) => { const p = pools[i * 4 + k]; if (p && !/^0x0+$/.test(p)) rows.push({ ...x, fee: f, pool: p }); }));
const bal = await many(rows.flatMap((r) => [{ to: USDG, fn: "balanceOf", args: [r.pool] }, { to: r.t, fn: "balanceOf", args: [r.pool] }, { to: r.pool, fn: "liquidity" }]));
rows.forEach((r, i) => { r.usdg = Number(bal[i * 3] ?? 0n) / 1e6; r.tok = Number(bal[i * 3 + 1] ?? 0n) / 1e18; r.liq = bal[i * 3 + 2]; });
rows.sort((a, b) => b.usdg - a.usdg);
console.log("block", head, "factory", factory, "weth", weth, "tokens", tokens.length);
for (const r of rows.slice(0, 22)) console.log(r.sym, r.t, "fee", r.fee, r.pool, "USDG", Math.round(r.usdg), "tok", r.tok.toFixed(2), "mult", r.mul == null ? "-" : Number(r.mul) / 1e18, "liq>0", r.liq > 0n);
const feeds = { NVDA: "0x379EC4f7C378F34a1B47E4F3cbeBCbAC3E8E9F15", TSLA: "0x4A1166a659A55625345e9515b32adECea5547C38", AAPL: "0x6B22A786bAa607d76728168703a39Ea9C99f2cD0", GOOGL: "0xF6f373a037c30F0e5010d854385cA89185AE638b", SPY: "0x319724394D3A0e3669269846abE664Cd621f9f6A", SNDK: "0xfb133Fa4B7b385802B693a293606682Df47109A3", MU: "0x425EEFdCf05ed6526C3cE61Af99429A228a6d596", ETH: "0x78F3556b67E17Df817D51Ef5a990cDaF09E8d3A9", USDG: "0x61B7e5650328764B076A108EFF5fa7282a1B9aD2", QQQ: "0x80901d846d5D7B030F26B480776EE3b29374C2ae", AMD: "0x943A29E7ae51A4798823ca9eEd2ed533B2A22C72", MSFT: "0x45C3C877C15E6BA2EBB19eA114Ea508d14C1Af2E", META: "0x7C38C00C30BEe9378381E7B6135d7283356D71b1", AMZN: "0xD5a1508ceD74c084eBf3cBe853e2C968fB2a651C", PLTR: "0x820ABedFF239034956B7A9d2F0a331f9F075eB4c", SPCX: "0xB265810950ba6c5C0Ff821c9963014a56fD8Bffb", CRCL: "0x6652eDf64bA3731C4F2D3ce821A0Fb1f1f6b482a" };
const fr = await many(Object.values(feeds).flatMap((f) => [{ to: f, fn: "latestRoundData" }, { to: f, fn: "description" }]));
const now = Date.now() / 1000; Object.keys(feeds).forEach((k, i) => console.log("feed", k, Number(fr[i * 2]?.[1] ?? 0n) / 1e8, "age h", ((now - Number(fr[i * 2]?.[3] ?? 0n)) / 3600).toFixed(2), fr[i * 2 + 1]));
for (const [n, a] of [["PoseidonT3", "0x3333333C0A88F9BE4fd23ed0536F9B6c427e3B93"], ["PoseidonT4", "0x4443338EF595F44e0121df4C21102677B142ECF0"], ["create2 deployer", "0x4e59b44847b379578588920cA78FbF26c0B4956C"]]) { const c = await rpc("eth_getCode", [a, "latest"]); console.log(n, a, "code", c.length / 2 - 1, keccak256(c)); }
