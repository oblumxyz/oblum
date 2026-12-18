/*
 * The publisher. Lists deposits that are not in the private set yet, checks where the money came from against a list of blocked
 * addresses, and adds the rest. For a one-time address that means everyone who sent tokens to it, not the address itself. Money that
 * came through any other contract is held until a person has looked at it. It prints what it would do; only --send sends.
 *
 *   OBLUM_BLOCKED_FILE=blocked.txt npm run keeper                       one pass, nothing sent
 *   OBLUM_BLOCKED_FILE=… OBLUM_PUBLISHER_KEY_FILE=… npm run keeper -- --send [--every 60]
 *
 * OBLUM_BLOCKED_FILE        text file, one address per line (# starts a comment). Required: without a list there is no check.
 * OBLUM_REVIEWED_FILE       optional text file, one label per line: held deposits a person has looked at and accepts
 * OBLUM_PUBLISHER_KEY_FILE  path of a file holding the publisher's private key. Only for --send.
 * OBLUM_WAIT_BLOCKS         how old a deposit must be, in blocks (default 600, about a minute)
 * Skipped deposits are printed every time; their owners can take them back with a ragequit.
 */
import { readFileSync } from "node:fs";
import { encodeFunctionData, type Hex } from "viem";
import { byAddress } from "@/config/assets";
import { CONTRACTS, contractsLive } from "@/config/contracts";
import { VAULT_ABI } from "@/lib/abi";
import { rpc } from "@/lib/feeds/rpc";
import { allEvents, shape } from "@/lib/server/events";
import { codeIsContract, screen, type Transfer } from "@/lib/server/screen";
import { accountFrom, receipt, sender } from "./lib.mts";

const argv = process.argv.slice(2);
const send = argv.includes("--send");
const every = argv.includes("--every") ? Number(argv[argv.indexOf("--every") + 1]) : 0;
const wait = Number(process.env.OBLUM_WAIT_BLOCKS ?? 600);

if (!contractsLive()) {
  console.log("The contracts are not deployed yet (src/config/contracts.ts). Nothing to do.");
  process.exit(0);
}
const file = process.env.OBLUM_BLOCKED_FILE;
if (!file) {
  console.error("OBLUM_BLOCKED_FILE is not set. Without a list there is no check, so nothing is approved.");
  process.exit(2);
}
const blocked = new Set(readFileSync(file, "utf8").split("\n").map((l) => l.split("#")[0].trim().toLowerCase()).filter(Boolean));
for (const b of blocked) if (!/^0x[0-9a-f]{40}$/.test(b)) throw new Error(`Not an address in the blocked list: ${b}`);
const account = send ? accountFrom("OBLUM_PUBLISHER_KEY_FILE") : null;
if (send && !account) {
  console.error("--send needs OBLUM_PUBLISHER_KEY_FILE.");
  process.exit(2);
}
const out = account ? sender(account) : null;

const reviewed = new Set((process.env.OBLUM_REVIEWED_FILE ? readFileSync(process.env.OBLUM_REVIEWED_FILE, "utf8") : "").split("\n").map((l) => l.split("#")[0].trim()).filter(Boolean));

const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const hex = (n: number) => `0x${n.toString(16)}`;
/** Transfers of one token into one address, from the first block of the contracts to the block of its deposit. */
async function into(asset: string, to: string, upto: number): Promise<Transfer[]> {
  const out: Transfer[] = [];
  let span = 400_000;
  for (let at = CONTRACTS.deployBlock; at <= upto; ) {
    const end = Math.min(upto, at + span - 1);
    try {
      const raw = await rpc<{ topics: string[]; data: string; blockNumber: string; logIndex: string }[]>("eth_getLogs", [{ address: asset, fromBlock: hex(at), toBlock: hex(end), topics: [TRANSFER, null, `0x${to.slice(2).toLowerCase().padStart(64, "0")}`] }]);
      out.push(...raw.map((l) => ({ from: `0x${l.topics[1].slice(26)}`, amount: BigInt(l.data), block: Number(l.blockNumber), log: Number(l.logIndex) })));
      at = end + 1;
    } catch (e) {
      if (span <= 2_000) throw e;
      span = Math.floor(span / 5);
    }
  }
  return out;
}

async function pass() {
  const { events, block } = await allEvents();
  const approved = new Set(shape(events, block).labels);
  const gone = new Set(events.filter((e) => e.name === "Ragequit").map((e) => String(e.args._label)));
  const factory = CONTRACTS.factory.toLowerCase();
  const oneTime = new Set(events.filter((e) => e.name === "Opened" && e.address === factory).map((e) => String(e.args.oneTime).toLowerCase()));
  const groups = new Map<string, bigint[]>();
  for (const e of events) {
    if (e.name !== "NoteDeposited") continue;
    const label = String(e.args.label);
    if (approved.has(label) || gone.has(label) || e.block > block - wait) continue;
    const asset = String(e.args.asset);
    const payer = String(e.args.payer);
    const v = await screen(
      { label, payer, exit: String(e.args.exitAddress), amount: BigInt(String(e.args.amount)), block: e.block, log: e.log },
      { blocked, reviewed, oneTime, vault: CONTRACTS.vault, isContract: async (a) => codeIsContract(await rpc<string>("eth_getCode", [a, "latest"])), into: (a) => into(asset, a, e.block) },
    );
    if (v.act !== "add") {
      console.log(`${v.act}  ${e.tx} label ${label}: ${v.why}`);
      continue;
    }
    groups.set(asset, [...(groups.get(asset) ?? []), BigInt(label)]);
  }
  if (groups.size === 0) console.log(`block ${block}: nothing to add`);
  for (const [asset, labels] of groups)
    for (let i = 0; i < labels.length; i += 64) {
      const part = labels.slice(i, i + 64);
      const name = byAddress(asset)?.symbol ?? asset;
      if (!out) {
        console.log(`would add ${part.length} ${name} deposit(s)`);
        continue;
      }
      const tx = await out(CONTRACTS.vault as Hex, encodeFunctionData({ abi: VAULT_ABI, functionName: "approveLabels", args: [asset as Hex, part] }));
      console.log(`added ${part.length} ${name} deposit(s) ${tx} ${(await receipt(tx)) ? "ok" : "FAILED"}`);
    }
}

for (;;) {
  await pass().catch((e) => {
    console.error("pass failed:", (e as Error).message);
    if (!every) process.exitCode = 1;
  });
  if (!every) break;
  await new Promise((r) => setTimeout(r, every * 1000));
}
