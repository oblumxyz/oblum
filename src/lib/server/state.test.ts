import { test } from "node:test";
import assert from "node:assert/strict";
import { poolPrice8 } from "@/lib/app/amounts";
import { readProof } from "./proofs";

test("pool price is right on both sides of a pair", () => {
  // 1 token (18 decimals) = 200 USDG (6 decimals)
  const q96 = 2n ** 96n;
  const sqrt = (n: bigint) => { let x = n, y = (x + 1n) / 2n; while (y < x) { x = y; y = (x + n / x) / 2n; } return x; };
  const ratio = (200n * 10n ** 6n * q96 * q96) / 10n ** 18n;
  const zero = poolPrice8(sqrt(ratio), true, 18);
  const one = poolPrice8((q96 * q96) / sqrt(ratio), false, 18);
  for (const p of [zero, one]) assert.ok(p > 199_99000000n && p < 200_01000000n, String(p));
});

test("a pasted proof is read in both common shapes and nothing else", () => {
  const raw = { proof: { pi_a: ["1", "2", "1"], pi_b: [["3", "4"], ["5", "6"], ["1", "0"]], pi_c: ["7", "8", "1"] }, publicSignals: ["1", "2", "3", "4"] };
  const r = readProof(raw)!;
  assert.equal(r.kind, "commitment");
  assert.deepEqual(r.proof.pB, [["4", "3"], ["6", "5"]]);
  assert.equal(readProof({ ...r.proof, pubSignals: Array(8).fill("1") })!.kind, "withdraw");
  assert.equal(readProof({ ...r.proof, pubSignals: ["1"] }), null);
  assert.equal(readProof({ ...r.proof, pA: ["x", "1"] }), null);
  assert.equal(readProof(null), null);
  assert.equal(readProof("hi"), null);
});
