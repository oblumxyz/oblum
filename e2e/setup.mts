/* Picks throwaway accounts and computes the addresses the deploy will have, so the site can be built before it. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { toEventSelector } from "viem";
import { addressesFrom } from "@/lib/deployPlan";
import { anyAddress, chain, newKey } from "./local.mts";

const dir = process.argv[2];
if (process.argv[3] === "again") {
  // Same accounts and addresses, the chain put back to where it was: the built site stays usable.
  const s = JSON.parse(readFileSync(join(dir, "setup.json"), "utf8"));
  await chain("anvil_reset", [{ forking: { jsonRpcUrl: process.env.E2E_FORK ?? "http://127.0.0.1:49472", blockNumber: s.config.deployBlock - 1 } }]);
  for (const a of s.funded) await chain("anvil_setBalance", [a, "0x8ac7230489e80000"]);
  process.exit(0);
}
mkdirSync(dir, { recursive: true });
const publisher = newKey();
const relayer = newKey();
const deployer = anyAddress();
const block = Number(BigInt(await chain<string>("eth_blockNumber")));
await chain("anvil_setBalance", [publisher.address, "0x8ac7230489e80000"]);
await chain("anvil_setBalance", [relayer.address, "0x8ac7230489e80000"]);
writeFileSync(join(dir, "publisher.key"), publisher.key, { mode: 0o600 });
writeFileSync(join(dir, "relayer.key"), relayer.key, { mode: 0o600 });
const blocked = anyAddress();
writeFileSync(join(dir, "blocked.txt"), `# end-to-end run\n${blocked}\n`);
const config = { ...addressesFrom(deployer, 0), deployBlock: block + 1 };
const mock = new URL("../contracts/out/MockV3Pool.sol/MockFeed.json", import.meta.url);
const alt = new URL("../contracts/out/Mocks.sol/MockFeed.json", import.meta.url);
const mockFeed = JSON.parse(readFileSync(existsSync(mock) ? mock : alt, "utf8")).deployedBytecode.object;
const env = { NEXT_PUBLIC_ROBINHOOD_RPC_URL: process.env.E2E_RPC ?? "http://127.0.0.1:7321", NEXT_PUBLIC_OBLUM_LOCAL: JSON.stringify(config), NEXT_PUBLIC_OBLUM_RELAYER_URL: "http://127.0.0.1:7322", NEXT_DIST_DIR: ".next-e2e" };
writeFileSync(join(dir, "setup.json"), JSON.stringify({ deployer, funded: [publisher.address, relayer.address], roles: { owner: anyAddress(), publisher: publisher.address, insurance: anyAddress(), treasury: anyAddress() }, alice: anyAddress(), bob: anyAddress(), carol: anyAddress(), blocked, config, mockFeed, crossedTopic: toEventSelector("Crossed(address,address,uint256,uint256)").slice(2), env }, null, 1));
writeFileSync(join(dir, "env.sh"), Object.entries(env).map(([k, v]) => `export ${k}='${v}'`).join("\n") + "\n");
console.log(`deployer ${deployer}, vault ${config.vault}, from block ${config.deployBlock}`);
