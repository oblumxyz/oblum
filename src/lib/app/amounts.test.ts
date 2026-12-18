import { test } from "node:test";
import assert from "node:assert/strict";
import { bySymbol } from "@/config/assets";
import { EXIT_FEE, TRADE_FEE, estimateOut, exact, parseAmount, pathOfSwap, show } from "./amounts";

test("amounts are parsed exactly or refused", () => {
  assert.equal(parseAmount("1.5", 6), 1_500_000n);
  assert.equal(parseAmount(".5", 6), 500_000n);
  assert.equal(parseAmount("1,000", 6), 1_000_000_000n);
  for (const bad of ["", ".", "1.1234567", "-1", "1e3", "abc"]) assert.equal(parseAmount(bad, 6), null);
  assert.equal(exact(parseAmount("0.000000000000000001", 18)!, 18), "0.000000000000000001");
});
test("a small balance never reads as zero", () => {
  assert.equal(show(1n, 18), "<0.00001");
  assert.equal(show(1_234_567_891n, 6), "1,234.56");
  assert.equal(show(0n, 6), "0");
});
test("fees round up like the contracts", () => {
  assert.equal(TRADE_FEE(100_000_000n), 25_000n);
  assert.equal(TRADE_FEE(1n), 1n);
  assert.equal(EXIT_FEE(100_000_000n), 500_000n);
  assert.equal(EXIT_FEE(1n), 1n);
});
test("the path starts and ends with the right tokens and passes through USDG", () => {
  const [u, n, m] = ["USDG", "NVDA", "META"].map((s) => bySymbol(s)!);
  assert.equal(pathOfSwap(u, n).length, 2 + 43 * 2);
  const p = pathOfSwap(n, m);
  assert.equal(p.length, 2 + 66 * 2);
  assert.ok(p.startsWith(n.address.toLowerCase()) && p.endsWith(m.address.slice(2).toLowerCase()) && p.includes(u.address.slice(2).toLowerCase()));
});
test("the estimate is below a fee-free conversion and scales", () => {
  const [u, n] = ["USDG", "NVDA"].map((s) => bySymbol(s)!);
  const out = estimateOut(u, n, 200_000_000n, () => 200n * 10n ** 8n)!;
  assert.ok(out < 10n ** 18n && out > (10n ** 18n * 998n) / 1000n);
  assert.equal(estimateOut(u, n, 200_000_000n, () => null), null);
});
