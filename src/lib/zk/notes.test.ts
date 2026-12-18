import { test } from "node:test";
import assert from "node:assert/strict";
import { commitmentOf, nullifierHashOf } from "./field";
import { assertUnused, changeSecrets, chooseOwn, entrySecrets, exitAddress, masterFromBytes, open, recover, totalOf, type DepositEvent, type PoolEvents } from "./notes";

const master = masterFromBytes(new Uint8Array(32).fill(77));
const scope = 123456789n;
const WALLET = "0x00000000000000000000000000000000000a11ce";
const BOB = "0x0000000000000000000000000000000000000b0b";
let label = 1000n;

function dep(index: number, value: bigint, exit: string): DepositEvent {
  const l = ++label;
  const pre = entrySecrets(master, scope, index).precommitment;
  return { label: l, value, precommitment: pre, commitment: commitmentOf(value, l, pre), exit, block: Number(l), tx: `0x${l}` };
}
const ev = (deposits: DepositEvent[], more: Partial<PoolEvents> = {}): PoolEvents => ({ deposits, spends: [], ragequits: [], leaves: deposits.map((d) => d.commitment), swapOutputs: [], ...more });
const run = (events: PoolEvents, records: Parameters<typeof recover>[0]["records"] = []) => recover({ master, asset: "USDG", scope, events, labels: new Set(), records });

test("secrets differ by index, pool, step and purpose", () => {
  const seen = new Set<string>();
  for (const s of [entrySecrets(master, scope, 0), entrySecrets(master, scope, 1), entrySecrets(master, scope + 1n, 0), changeSecrets(master, scope, 0), changeSecrets(master, scope, 1)]) {
    seen.add(String(s.nullifier));
    seen.add(String(s.secret));
  }
  assert.equal(seen.size, 10);
});

test("a change note is followed through two partial spends and a ragequit", () => {
  const d = dep(0, 100n, WALLET);
  const c1 = changeSecrets(master, d.label, 1);
  const c2 = changeSecrets(master, d.label, 2);
  const spends = [
    { nullifierHash: nullifierHashOf(entrySecrets(master, scope, 0).nullifier), value: 30n, newCommitment: commitmentOf(70n, d.label, c1.precommitment), block: 5, tx: "0x5" },
    { nullifierHash: nullifierHashOf(c1.nullifier), value: 20n, newCommitment: commitmentOf(50n, d.label, c2.precommitment), block: 6, tx: "0x6" },
  ];
  let r = run(ev([d], { spends }));
  assert.equal(totalOf(r.notes), 50n);
  assert.equal(open(r.notes)[0].step, 2);
  r = run(ev([d], { spends, ragequits: [{ commitment: commitmentOf(50n, d.label, c2.precommitment), label: d.label, value: 50n, block: 7, tx: "0x7" }] }));
  assert.equal(totalOf(r.notes), 0n);
});

for (const copyFirst of [true, false])
  for (const copyValue of [2n, 500n])
    test(`a copied deposit (${copyValue === 2n ? "smaller" : "larger"}, ${copyFirst ? "before" : "after"} the owner's) is never counted or chosen`, () => {
      const make = (exitOwn: string) => {
        const mine = () => dep(0, 100n, exitOwn);
        const copy = () => dep(0, copyValue, BOB);
        if (copyFirst) {
          const c = copy();
          return { c, m: mine(), list: [] as DepositEvent[] };
        }
        const m = mine();
        return { m, c: copy(), list: [] as DepositEvent[] };
      };
      // 1. deposit from a wallet, this browser still has its record
      let { m, c } = make(WALLET);
      const order = (a: DepositEvent, b: DepositEvent) => (copyFirst ? [b, a] : [a, b]);
      let r = run(ev(order(m, c)), [{ scope: String(scope), index: 0, exit: WALLET }]);
      assert.equal(totalOf(r.notes), 100n);
      assert.equal(r.copies.length, 1);
      assert.equal(r.copies[0].label, c.label);
      // 2. a one-time address or swap result, recovered from the backup alone: the derived exit address decides
      ({ m, c } = make(exitAddress(master, scope, 0)));
      r = run(ev(order(m, c)));
      assert.equal(totalOf(r.notes), 100n);
      assert.equal(open(r.notes)[0].label, m.label);
    });

test("with no record and no matching address the larger amount is taken, and the sum is never shown", () => {
  const r = run(ev([dep(0, 2n, BOB), dep(0, 100n, WALLET)]));
  assert.equal(totalOf(r.notes), 100n);
  assert.equal(r.copies.length, 1);
});

test("a copy that also copies the exit address cannot hide the owner's note", () => {
  const exit = exitAddress(master, scope, 0);
  const dust = dep(0, 1n, exit);
  const mine = dep(0, 100n, exit);
  assert.equal(totalOf(run(ev([dust, mine])).notes), 100n);
  // a known label wins even over a larger copy
  const big = dep(0, 900n, exit);
  assert.equal(chooseOwn([big, mine], exit, { scope: String(scope), index: 0, exit, label: String(mine.label) }).label, mine.label);
});

test("a wallet deposit recovered from the backup alone is found through the connected wallet", () => {
  const mine = dep(0, 100n, WALLET);
  const r = recover({ master, asset: "USDG", scope, events: ev([dep(0, 500n, BOB), mine]), labels: new Set(), wallet: WALLET });
  assert.equal(totalOf(r.notes), 100n);
});

test("an index is never offered twice: chain, records and abandoned orders all count", () => {
  assert.equal(run(ev([])).nextIndex, 0);
  assert.equal(run(ev([dep(0, 5n, WALLET)])).nextIndex, 1);
  const records = [{ scope: String(scope), index: 4, exit: WALLET }]; // sent, never seen on chain
  assert.equal(run(ev([dep(0, 5n, WALLET)]), records).nextIndex, 5);
  const e = ev([dep(1, 5n, BOB)]);
  assert.throws(() => assertUnused(entrySecrets(master, scope, 1).precommitment, 1, e, [], scope), /already on the chain/);
  assert.throws(() => assertUnused(entrySecrets(master, scope, 4).precommitment, 4, e, records, scope), /already used/);
  assertUnused(entrySecrets(master, scope, 5).precommitment, 5, e, records, scope);
});

test("notes beyond a short gap are still found", () => {
  assert.equal(totalOf(run(ev([dep(15, 7n, WALLET)])).notes), 7n);
});
