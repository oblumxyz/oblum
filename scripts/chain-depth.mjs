#!/usr/bin/env node
// Price impact of 1,000 and 10,000 USDG buys in the official USDG pools, from the pool's own in-range liquidity (read only).
// Also reads oraclePaused() on the stock tokens and each stock feed's last rounds, to see how it behaves at weekends.
import { encodeFunctionData, decodeFunctionResult, parseAbi } from "viem";
import { call } from "./rhrpc.mjs";
const abi = parseAbi(["function slot0() view returns (uint160,int24,uint16,uint16,uint16,uint8,bool)", "function liquidity() view returns (uint128)", "function token0() view returns (address)", "function oraclePaused() view returns (bool)", "function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)", "function getRoundData(uint80) view returns (uint80,int256,uint256,uint256,uint80)"]);
const r = async (to, fn, args = []) => decodeFunctionResult({ abi, functionName: fn, data: await call(to.toLowerCase(), encodeFunctionData({ abi, functionName: fn, args })) });
const USDG = "0x5fc5360d0400a0fd4f2af552add042d716f1d168";
const P = { SPCX3000: "0xEb07d9587eFD1778dFb9c385Ec43EF6d5F9fE401", SPCX500: "0xc61284332117c3FB23A2A56cceFFD07F7aF60029", WETH100: "0x52e65B17fB6E5BA00Ed806f37Afcd2DaA50271Ca", WETH500: "0x69BfaF19C9f377BB306a89aEd9F6B07e2c1a8d9a", MU3000: "0xd057B1Bc54917855BBee58eAd58647f47caB35E5", AMZN3000: "0x8AC92DA74AB5F3b1d024Dc1943Ad7e15Dc4179Ef", CRCL3000: "0x654E4143e82a5824445Ade0824351C2A9ACD95a8", NVDA500: "0xd4EB21209C4D6093f80B5b84f5C45cc093EA14a3", META500: "0xBFEB2e8aDC8AD18878cB4c625e24030B9671E44D", TSLA3000: "0xf4ACdAEEB7022862A763C9B1B885e11191c889E3", QQQ500: "0xD60A5d14dB690B7Afad71F76B108071D7175597d", AMD3000: "0x48D284A2A4d3DC1b3Da08231Fe44317e7e7Aa51f", GOOGL500: "0x34D0dC122CF9A8Eb296fC5e0D3A233625D7d19b7" };
for (const [k, p] of Object.entries(P)) {
  const [s, L, t0] = await Promise.all([r(p, "slot0"), r(p, "liquidity"), r(p, "token0")]);
  const sp = Number(s[0]) / 2 ** 96, l = Number(L), u0 = t0.toLowerCase() === USDG;
  const imp = (usd) => { const a = usd * 1e6; return u0 ? (1 + (a * sp) / l) ** 2 - 1 : (1 + a / (l * sp)) ** 2 - 1; };
  const px = u0 ? 1e12 / (sp * sp) : sp * sp * 1e12;
  console.log(k, "price", px.toFixed(3), "impact 1k", (imp(1000) * 100).toFixed(3) + "%", "10k", (imp(10000) * 100).toFixed(3) + "%");
}
for (const t of ["0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC", "0x322F0929c4625eD5bAd873c95208D54E1c003b2d"]) console.log("oraclePaused", t, await r(t, "oraclePaused"));
const f = "0x379EC4f7C378F34a1B47E4F3cbeBCbAC3E8E9F15"; const last = await r(f, "latestRoundData"); let prev = Number(last[3]), gaps = [];
for (let i = 1; i <= 120; i++) { const q = await r(f, "getRoundData", [last[0] - BigInt(i)]).catch(() => null); if (!q) break; gaps.push([(prev - Number(q[3])) / 3600, new Date(Number(q[3]) * 1000).toISOString()]); prev = Number(q[3]); }
console.log("NVDA feed longest gaps h", gaps.sort((a, b) => b[0] - a[0]).slice(0, 6));
