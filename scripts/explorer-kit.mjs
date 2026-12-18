#!/usr/bin/env node
// Writes the Blockscout verification kit: one standard JSON input per contract with the exact compiler settings of foundry.toml,
// VERIFY.txt, and, when a deployment is given, the addresses and the constructor arguments.
//   node scripts/explorer-kit.mjs --out <dir> [--solc <path>]                    before a deploy
//   node scripts/explorer-kit.mjs --out <dir> --deploy <file> [--solc <path>]    after it; <file> is the JSON the deploy page prints
//                                                                                 plus "deployer", "nonce" and "roles"
// With --solc every JSON is compiled and must give exactly the creation code in src/lib/contracts/creation.json.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, all) => (v.startsWith("--") ? [...acc, [v.slice(2), all[i + 1]]] : acc), []));
if (!args.out) throw new Error("--out <dir> is needed");
const root = fileURLToPath(new URL("../contracts/", import.meta.url));
const code = JSON.parse(readFileSync(new URL("../src/lib/contracts/creation.json", import.meta.url)));
const toml = readFileSync(join(root, "foundry.toml"), "utf8");
const remappings = [...toml.matchAll(/^\s+"([^"=]+=[^"]+)",$/gm)].map((m) => m[1]).filter((r) => !r.startsWith("forge-std"));
const map = remappings.map((r) => r.split("="));
const FILES = {
  OblumTimelock: "src/OblumTimelock.sol", OblumFeeRouter: "src/OblumFeeRouter.sol", OblumVault: "src/OblumVault.sol",
  WithdrawalVerifier: "vendor/privacy-pools/contracts/verifiers/WithdrawalVerifier.sol", CommitmentVerifier: "vendor/privacy-pools/contracts/verifiers/CommitmentVerifier.sol",
  OblumPool: "src/OblumPool.sol", OblumExecutor: "src/OblumExecutor.sol", OblumOneTimeFactory: "src/OblumOneTimeFactory.sol",
};
function collect(file, seen = {}) {
  if (seen[file]) return seen;
  const content = readFileSync(join(root, file), "utf8");
  seen[file] = { content };
  for (const m of content.matchAll(/^\s*(?:import\s+(?:[^'"]*?\s+from\s+)?|\}\s*from\s+)["']([^"']+)["']/gm)) {
    const hit = map.filter(([from]) => m[1].startsWith(from)).sort((a, b) => b[0].length - a[0].length)[0];
    collect(m[1].startsWith(".") ? normalize(join(dirname(file), m[1])) : hit ? hit[1] + m[1].slice(hit[0].length) : m[1], seen);
  }
  return seen;
}
mkdirSync(args.out, { recursive: true });
let plan = null;
if (args.deploy) {
  const d = JSON.parse(readFileSync(args.deploy, "utf8"));
  plan = JSON.parse(execFileSync("npx", ["tsx", "-e", `import("./src/lib/deployPlan.ts").then(async(m)=>{const c=(await import("./src/lib/contracts/creation.json",{with:{type:"json"}})).default;console.log(JSON.stringify(m.deployPlan(c,${JSON.stringify(d.deployer)},${Number(d.nonce)},${JSON.stringify(d.roles)}).steps.map(({name,contract,address,args})=>({name,contract,address,args}))))})`], { cwd: fileURLToPath(new URL("..", import.meta.url)), encoding: "utf8", env: { ...process.env, NODE_OPTIONS: "--conditions=react-server" } }));
  if (plan.find((x) => x.name === "OblumVault").address.toLowerCase() !== d.vault.toLowerCase()) throw new Error("deployer, nonce and roles do not give the vault address in the file");
}
const lines = ["OBLUM verification kit (Robinhood Chain 4663) for Blockscout", "Compiler: v0.8.28+commit.7893614a", "Optimizer: enabled, 800 runs, via IR; EVM version cancun; metadata bytecodeHash none, no CBOR", ""];
for (const [name, file] of Object.entries(FILES)) {
  if (!existsSync(join(root, file))) throw new Error(`missing ${file}`);
  const sources = collect(file);
  const libs = {};
  for (const [n, a] of [["PoseidonT3", "0x3333333C0A88F9BE4fd23ed0536F9B6c427e3B93"], ["PoseidonT4", "0x4443338EF595F44e0121df4C21102677B142ECF0"]]) {
    if (sources[`vendor/poseidon/${n}.sol`]) libs[`vendor/poseidon/${n}.sol`] = { [n]: a };
  }
  const input = { language: "Solidity", sources, settings: { remappings, optimizer: { enabled: true, runs: 800 }, viaIR: true, evmVersion: "cancun", metadata: { bytecodeHash: "none", appendCBOR: false, useLiteralContent: false }, libraries: libs, outputSelection: { "*": { "*": ["abi", "evm.bytecode.object", "evm.deployedBytecode.object"] } } } };
  writeFileSync(join(args.out, `${name}.json`), JSON.stringify(input, null, 1));
  if (args.solc) {
    const res = JSON.parse(execFileSync(args.solc, ["--standard-json"], { input: JSON.stringify(input), maxBuffer: 256 << 20 }).toString());
    const bad = (res.errors ?? []).filter((e) => e.severity === "error");
    const same = !bad.length && `0x${res.contracts[file][name].evm.bytecode.object}` === code[name];
    console.log(`${same ? "PASS" : "FAIL"} ${name}.json compiles to this repository's creation code${bad.length ? ` (${bad[0].message})` : ""}`);
    if (!same) process.exitCode = 1;
  }
  const steps = plan ? plan.filter((x) => x.contract === name) : [{ name, address: "(fill in after the deploy)", args: null }];
  for (const s of steps) {
    const id = s.name.replace(" ", "-");
    let a = "none (leave empty)";
    if (s.args === null) a = /Verifier$/.test(name) ? a : `${id}.args.txt (written after the deploy)`;
    else if (s.args !== "0x") {
      writeFileSync(join(args.out, `${id}.args.txt`), s.args.slice(2));
      a = `${id}.args.txt (${s.args.length / 2 - 1} bytes, ABI-encoded, no 0x)`;
    }
    lines.push(id, `  Address:              ${s.address}`, `  Contract (file:name): ${file}:${name}`, `  Standard JSON input:  ${name}.json`, `  License:              ${/Verifier$/.test(name) ? "GPL-3.0" : "MIT"}`, `  Constructor args:     ${a}`, "");
  }
}
writeFileSync(join(args.out, "VERIFY.txt"), lines.join("\n"));
console.log(`kit written to ${args.out}`);
