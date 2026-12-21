/*
 * Writes the fifteen transactions that deploy OBLUM, unsigned, for the account and the roles you name. It sends nothing.
 *   npm run deploy-plan -- --from <0x> --nonce <n> --owner <0x> --publisher <0x> --insurance <0x> --treasury <0x> [--out <file>]
 * --nonce is the next nonce of that account: contract addresses depend on it, so the account must send nothing else in between.
 * Send "steps" in order with a wallet or tool you trust: a step with "to": null creates a contract (for example `cast send --create`),
 * the last one is a call to the vault. Then put the addresses and the block of the first transaction into src/config/contracts.ts and
 * run `npm run verify-deployment`. The file is also what scripts/explorer-kit.mjs --deploy reads.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { isAddress } from "viem";
import { deployPlan, type Roles } from "@/lib/deployPlan";

const arg = (k: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const address = (k: string) => {
  const v = arg(k) ?? "";
  if (!isAddress(v) || /^0x0{40}$/.test(v)) throw new Error(`--${k} needs an address.`);
  return v;
};
const nonce = Number(arg("nonce"));
if (arg("nonce") === undefined || !Number.isInteger(nonce) || nonce < 0) throw new Error("--nonce needs the next nonce of the account.");
const deployer = address("from");
const roles: Roles = { owner: address("owner"), publisher: address("publisher"), insurance: address("insurance"), treasury: address("treasury") };
if (roles.owner.toLowerCase() === roles.publisher.toLowerCase()) throw new Error("Use a separate account for the publisher.");

const creation = JSON.parse(readFileSync(new URL("../src/lib/contracts/creation.json", import.meta.url), "utf8")) as Record<string, string>;
const { steps, addresses } = deployPlan(creation, deployer, nonce, roles);
const text = JSON.stringify({ ...addresses, deployer, nonce, roles, steps: steps.map((s) => ({ name: s.name, to: s.contract ? null : s.address, creates: s.contract ? s.address : null, data: s.data })) }, null, 2);
const out = arg("out");
if (out) writeFileSync(out, `${text}\n`);
else console.log(text);
