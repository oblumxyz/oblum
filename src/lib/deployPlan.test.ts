import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { ASSETS } from "@/config/assets";
import { deployPlan } from "./deployPlan";
import creation from "./contracts/creation.json";
import sums from "./contracts/sums.json";

const a = (n: number) => `0x${n.toString(16).padStart(40, "0")}` as const;
test("fifteen transactions, every address known beforehand, code matching its sum", () => {
  const { steps, addresses } = deployPlan(creation, a(1), 7, { owner: a(2), publisher: a(3), insurance: a(4), treasury: a(5) });
  assert.equal(steps.length, 8 + ASSETS.length);
  assert.equal(new Set(steps.slice(0, -1).map((s) => s.address)).size, steps.length - 1);
  assert.equal(steps.at(-1)!.address, addresses.vault);
  const pool = steps.find((s) => s.name === "OblumPool NVDA")!;
  assert.ok(pool.args.toLowerCase().includes(addresses.vault.slice(2).toLowerCase()));
  for (const [n, hex] of Object.entries(creation)) assert.equal(createHash("sha256").update(Buffer.from(hex.slice(2), "hex")).digest("hex"), (sums as Record<string, string>)[n]);
});
