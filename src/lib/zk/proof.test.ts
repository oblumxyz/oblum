import { after, test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { groth16 } from "snarkjs";
import { commitmentOf, contextOf, nullifierHashOf } from "./field";
import { changeSecrets, entrySecrets, masterFromBytes } from "./notes";
import { ZK_FILES, commitmentSignals, toSolidity, withdrawSignals } from "./prove";
import { pathOf, treeOf } from "./tree";
import { seal, unseal } from "./backup";

const read = (p: string) => readFileSync(new URL(`../../../public${p}`, import.meta.url));
// snarkjs keeps verifier threads open; without this the test process would never end.
after(() => (globalThis as { curve_bn128?: { terminate(): Promise<void> } }).curve_bn128?.terminate());

const master = masterFromBytes(new Uint8Array(32).fill(9));

test("the served circuit files are the published ones", () => {
  for (const c of Object.values(ZK_FILES)) for (const f of [c.wasm, c.zkey]) {
    const b = read(f.path);
    assert.equal(b.length, f.bytes);
    assert.equal(createHash("sha256").update(b).digest("hex"), f.sha256);
  }
});

test("a withdrawal proof verifies, says what was spent, and fails after one change", async () => {
  const s = entrySecrets(master, 5n, 0);
  const label = 99n;
  const mine = commitmentOf(100n, label, s.precommitment);
  const next = changeSecrets(master, label, 1);
  const context = contextOf({ processooor: "0x00000000000000000000000000000000000000aa", data: "0x1234" }, 5n);
  const signals = withdrawSignals({ value: 40n, existingValue: 100n, label, existing: s, next, state: pathOf(treeOf([11n, mine, 22n]), mine), set: pathOf(treeOf([label]), label), context });
  const raw = await groth16.fullProve(signals, read("/zk/withdraw.wasm"), read("/zk/withdraw.zkey"), undefined, undefined, { singleThread: true });
  const vkey = JSON.parse(read("/zk/withdraw.vkey.json").toString());
  assert.ok(await groth16.verify(vkey, raw.publicSignals, raw.proof));
  const p = toSolidity(raw).pubSignals.map(BigInt);
  assert.equal(p[0], commitmentOf(60n, label, next.precommitment));
  assert.equal(p[1], nullifierHashOf(s.nullifier));
  assert.equal(p[2], 40n);
  assert.equal(p[7], context);
  const bent = [...raw.publicSignals];
  bent[2] = "41";
  assert.equal(await groth16.verify(vkey, bent, raw.proof), false);
});

test("a ragequit proof verifies against the published key", async () => {
  const raw = await groth16.fullProve(commitmentSignals({ value: 7n, label: 8n, nullifier: 9n, secret: 10n }), read("/zk/commitment.wasm"), read("/zk/commitment.zkey"), undefined, undefined, { singleThread: true });
  assert.ok(await groth16.verify(JSON.parse(read("/zk/commitment.vkey.json").toString()), raw.publicSignals, raw.proof));
});

test("a backup opens with its password only, and a damaged one is refused", async () => {
  const sealed = await seal(master, "correct horse battery");
  assert.equal(await unseal(JSON.parse(JSON.stringify(sealed)), "correct horse battery"), master);
  await assert.rejects(unseal(sealed, "wrong horse battery"), /password/);
  await assert.rejects(unseal({ ...sealed, data: sealed.data.slice(4) }, "correct horse battery"));
  await assert.rejects(unseal({ hello: 1 }, "x"), /not an OBLUM/);
  await assert.rejects(seal(master, "short"), /10 characters/);
  assert.ok(!JSON.stringify(sealed).includes(master.toString(16)));
});
