#!/usr/bin/env node
// Copies creation code from the forge build (contracts/out) into src/lib/contracts/ for the local deploy tool, the anvil deploy
// script and verify-deployment, and the runtime code of the two proof verifiers for the proof check that works before a deploy.
//   node scripts/contracts-artifacts.mjs            write
//   node scripts/contracts-artifacts.mjs --check    write nothing; exit 1 if the committed files differ from the build
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const NAMES = ["OblumTimelock", "OblumFeeRouter", "OblumVault", "WithdrawalVerifier", "CommitmentVerifier", "OblumPool", "OblumExecutor", "OblumOneTimeFactory"];
const load = (n) => JSON.parse(readFileSync(join(root, "contracts", "out", `${n}.sol`, `${n}.json`), "utf8"));
const sha = (hex) => createHash("sha256").update(Buffer.from(hex.slice(2), "hex")).digest("hex");
const creation = {}, sums = {}, runtime = {};
for (const n of NAMES) {
  const j = load(n);
  if (/__\$/.test(j.bytecode.object)) throw new Error(`${n} still has an unlinked library`);
  creation[n] = j.bytecode.object;
  sums[n] = sha(j.bytecode.object);
  if (n.endsWith("Verifier")) runtime[n] = j.deployedBytecode.object;
}
const oneTime = JSON.parse(readFileSync(join(root, "contracts", "out", "OblumOneTimeFactory.sol", "OblumOneTime.json"), "utf8")).bytecode.object;
const dir = join(root, "src", "lib", "contracts");
const files = { "creation.json": JSON.stringify(creation) + "\n", "sums.json": JSON.stringify(sums, null, 2) + "\n", "verifiers.json": JSON.stringify(runtime) + "\n", "onetime.json": JSON.stringify({ creation: oneTime }) + "\n" };
if (process.argv.includes("--check")) {
  const stale = Object.entries(files).filter(([f, body]) => { try { return readFileSync(join(dir, f), "utf8") !== body; } catch { return true; } });
  for (const [f] of stale) console.log(`FAIL src/lib/contracts/${f} differs from contracts/out (run npm run contracts:artifacts)`);
  if (stale.length) process.exit(1);
  console.log("PASS src/lib/contracts matches the forge build");
} else {
  mkdirSync(dir, { recursive: true });
  for (const [f, body] of Object.entries(files)) writeFileSync(join(dir, f), body);
}
for (const n of NAMES) console.log(n.padEnd(22), String(creation[n].length / 2 - 1).padStart(6), "bytes", sums[n]);
