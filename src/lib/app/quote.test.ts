import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { USDG, bySymbol, type Asset } from "@/config/assets";
import { LowerQuote, NO_PRICE, freshQuote, quote } from "./quote";

const [usdg, nvda, weth] = ["USDG", "NVDA", "WETH"].map((s) => bySymbol(s)!);
const root = (n: bigint) => { let x = n, y = (x + 1n) / 2n; while (y < x) { x = y; y = (x + n / x) / 2n; } return x; };
/** What a pool's slot0 holds when one whole token costs `usd` USDG. */
const sqrtAt = (t: Asset, usd: bigint) => {
  const q = 1n << 192n, whole = 10n ** BigInt(t.decimals), dollars = usd * 10n ** 6n;
  return BigInt(t.address) < BigInt(USDG) ? root((dollars * q) / whole) : root((whole * q) / dollars);
};
const ask = { a: usdg, b: nvda, amount: 100_000_000n, relayFee: 0n, bps: 100n };
/** The old snapshot on the screen: 144 dollars. */
const seen = quote(ask, () => 144n * 10n ** 8n)!.least;

test("a price that moved against the visitor is not signed: the new number is shown first", async () => {
  const e = await freshQuote(ask, seen, async () => sqrtAt(nvda, 160n)).then(() => null, (x: unknown) => x);
  assert.ok(e instanceof LowerQuote);
  assert.ok(e.now.least < seen);
  assert.match(e.message, /press Trade again/);
  // The next click compares with the number that is on the screen now, so it goes through.
  assert.deepEqual(await freshQuote(ask, e.now.least, async () => sqrtAt(nvda, 160n)), e.now);
});

test("the sealed minimum comes from the fresh price, also when that is better than the old snapshot", async () => {
  const now = await freshQuote(ask, seen, async () => sqrtAt(nvda, 120n));
  assert.ok(now.least > seen);
  assert.equal(now.least, (now.est * 9_900n) / 10_000n);
});

test("both pools of a trade between two tokens are read, and USDG needs none", async () => {
  const pools: string[] = [];
  const at = async (p: string) => (pools.push(p), p === nvda.pool ? sqrtAt(nvda, 144n) : sqrtAt(weth, 1500n));
  await freshQuote({ ...ask, a: weth, amount: 10n ** 17n }, 0n, at);
  assert.deepEqual(pools.sort(), [nvda.pool, weth.pool].sort());
  pools.length = 0;
  await freshQuote({ ...ask, a: nvda, b: usdg, amount: 10n ** 17n }, 0n, at);
  assert.deepEqual(pools, [nvda.pool]);
});

test("a failed fresh read refuses the trade and never falls back to the snapshot", async () => {
  await assert.rejects(freshQuote(ask, seen, async () => { throw new Error("RPC 429 https://node/key"); }), { message: NO_PRICE });
  await assert.rejects(freshQuote(ask, 0n, async () => 0n), { message: NO_PRICE });
});

test("the trade form seals only the fresh minimum", () => {
  const go = readFileSync(new URL("../../components/app/Trade.tsx", import.meta.url), "utf8").split("export function Leave()")[0];
  assert.match(go, /minOut: fresh\.least/);
  assert.ok(go.indexOf("await freshQuote(") > 0 && go.indexOf("await freshQuote(") < go.indexOf("await makeSwap("));
});
