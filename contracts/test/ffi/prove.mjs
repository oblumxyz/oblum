#!/usr/bin/env node
// Makes the Groth16 proofs the forge tests need, with the published final keys. Called through vm.ffi.
//   withdraw   value label nullifier secret withdrawn newNullifier newSecret context stateLeaves(csv) aspLeaves(csv)
//   commitment value label nullifier secret
//   hash       a,b,...            -> Poseidon
//   root       leaves(csv)        -> root of the tree, computed apart from the Solidity library
// Prints ABI-encoded results as hex. Proofs are cached by their inputs in test/.proofs (never committed).
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { encodeAbiParameters } from "viem";
import { LeanIMT } from "@zk-kit/lean-imt";
import { poseidon1 } from "poseidon-lite/poseidon1";
import { poseidon2 } from "poseidon-lite/poseidon2";
import { poseidon3 } from "poseidon-lite/poseidon3";
import * as snarkjs from "snarkjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const zk = path.join(here, "../../../public/zk");
const [, , kind, ...a] = process.argv;
const out = (types, values) => { process.stdout.write(encodeAbiParameters(types, values)); process.exit(0); };
const U = { type: "uint256" };

if (kind === "hash") {
  const v = a[0].split(",").map(BigInt);
  out([U], [[null, poseidon1, poseidon2, poseidon3][v.length](v)]);
}
if (kind === "root") {
  const t = new LeanIMT((x, y) => poseidon2([x, y]));
  t.insertMany(a[0].split(",").map(BigInt));
  out([U], [t.root]);
}
const merkle = (csv, leaf) => {
  const t = new LeanIMT((x, y) => poseidon2([x, y]));
  t.insertMany(csv.split(",").map(BigInt));
  const i = t.indexOf(leaf);
  if (i < 0) throw new Error("leaf not in tree");
  const p = t.generateProof(i);
  return { root: p.root, index: BigInt(p.index || 0) /* NaN for a one-leaf tree */, depth: BigInt(t.depth), siblings: [...p.siblings, ...Array(32 - p.siblings.length).fill(0n)] };
};
let input;
if (kind === "withdraw") {
  const [value, label, nullifier, secret, withdrawn, newNullifier, newSecret, context] = a.slice(0, 8).map(BigInt);
  const s = merkle(a[8], poseidon3([value, label, poseidon2([nullifier, secret])]));
  const g = merkle(a[9], label);
  input = { withdrawnValue: withdrawn, stateRoot: s.root, stateTreeDepth: s.depth, ASPRoot: g.root, ASPTreeDepth: g.depth, context, label, existingValue: value, existingNullifier: nullifier, existingSecret: secret, newNullifier, newSecret, stateSiblings: s.siblings, stateIndex: s.index, ASPSiblings: g.siblings, ASPIndex: g.index };
} else {
  const [value, label, nullifier, secret] = a.map(BigInt);
  input = { value, label, nullifier, secret };
}
const key = createHash("sha256").update(kind + JSON.stringify(input, (_, v) => (typeof v === "bigint" ? v.toString() : v))).digest("hex");
const cacheDir = path.join(here, "../.proofs");
const file = path.join(cacheDir, key + ".json");
let r;
if (fs.existsSync(file)) r = JSON.parse(fs.readFileSync(file, "utf8"));
else {
  r = await snarkjs.groth16.fullProve(input, path.join(zk, kind + ".wasm"), path.join(zk, kind + ".zkey"));
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ proof: r.proof, publicSignals: r.publicSignals }));
}
const p = r.proof, n = r.publicSignals.length;
const one = (x) => x.map(BigInt);
out(
  [{ type: "uint256[2]" }, { type: "uint256[2][2]" }, { type: "uint256[2]" }, { type: `uint256[${n}]` }],
  [one(p.pi_a.slice(0, 2)), [one([p.pi_b[0][1], p.pi_b[0][0]]), one([p.pi_b[1][1], p.pi_b[1][0]])], one(p.pi_c.slice(0, 2)), one(r.publicSignals)],
);
