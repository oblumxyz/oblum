import "server-only";
import { decodeEventLog, type Abi } from "viem";
import { ASSETS, byAddress } from "@/config/assets";
import { CONTRACTS, contractsLive } from "@/config/contracts";
import { EXECUTOR_ABI, FACTORY_ABI, FEE_ABI, POOL_ABI, TIMELOCK_ABI, VAULT_ABI } from "@/lib/abi";
import { rpc } from "@/lib/feeds/rpc";

/*
 * Every event of OBLUM's contracts, read from the chain by this server and kept in memory. Logs older than SETTLE blocks are kept;
 * the newest ones are read again on each refresh, so a replaced block cannot leave a wrong note behind. The browser rebuilds the
 * trees from this and compares the roots with the chain, so it does not have to trust the list.
 */
const SETTLE = 60;
const START_SPAN = 400_000;
const FRESH_MS = 4_000;
const MAX_BYTES = 12_000_000;

type RawLog = { address: string; topics: string[]; data: string; blockNumber: string; transactionHash: string; logIndex: string };
export type Ev = { name: string; args: Record<string, unknown>; address: string; block: number; tx: string; log: number };

const ABI = [...VAULT_ABI, ...POOL_ABI, ...EXECUTOR_ABI, ...FACTORY_ABI, ...FEE_ABI, ...TIMELOCK_ABI].filter((x) => x.type === "event") as Abi;

export const contractAddresses = () => [CONTRACTS.vault, CONTRACTS.executor, CONTRACTS.factory, CONTRACTS.feeRouter, CONTRACTS.timelock, ...Object.values(CONTRACTS.pools)].filter(Boolean).map((a) => a.toLowerCase());

export function decode(l: RawLog): Ev | null {
  try {
    const d = decodeEventLog({ abi: ABI, topics: l.topics as [`0x${string}`], data: l.data as `0x${string}` }) as unknown as { eventName: string; args: Record<string, unknown> };
    return { name: d.eventName, args: d.args, address: l.address.toLowerCase(), block: Number(BigInt(l.blockNumber)), tx: l.transactionHash, log: Number(BigInt(l.logIndex)) };
  } catch {
    return null;
  }
}

const hex = (n: number) => `0x${n.toString(16)}`;
async function logs(from: number, to: number): Promise<Ev[]> {
  const out: Ev[] = [];
  let span = START_SPAN;
  for (let at = from; at <= to; ) {
    const end = Math.min(to, at + span - 1);
    try {
      const raw = await rpc<RawLog[]>("eth_getLogs", [{ address: contractAddresses(), fromBlock: hex(at), toBlock: hex(end) }], MAX_BYTES);
      for (const l of raw) {
        const e = decode(l);
        if (e) out.push(e);
      }
      at = end + 1;
    } catch (e) {
      if (span <= 2_000) throw e;
      span = Math.floor(span / 5);
    }
  }
  return out;
}

const mem = { kept: [] as Ev[], upto: 0, all: [] as Ev[], head: 0, at: 0 };
let running: Promise<{ events: Ev[]; block: number }> | null = null;

export async function allEvents(): Promise<{ events: Ev[]; block: number }> {
  if (!contractsLive()) return { events: [], block: 0 };
  if (Date.now() - mem.at < FRESH_MS) return { events: mem.all, block: mem.head };
  running ??= (async () => {
    try {
      const head = Number(BigInt(await rpc<string>("eth_blockNumber", [])));
      const from = Math.max(mem.upto + 1, CONTRACTS.deployBlock);
      const fresh = from <= head ? await logs(from, head) : [];
      const edge = head - SETTLE;
      const settled = fresh.filter((e) => e.block <= edge);
      if (settled.length) mem.kept = mem.kept.concat(settled);
      if (edge > mem.upto) mem.upto = edge;
      mem.all = mem.kept.concat(fresh.filter((e) => e.block > edge));
      mem.head = head;
      mem.at = Date.now();
      return { events: mem.all, block: head };
    } finally {
      running = null;
    }
  })();
  return running;
}

/* ---------- shaped for the browser ---------- */

export type PoolFeed = {
  deposits: { commitment: string; label: string; value: string; precommitment: string; exit: string; block: number; tx: string }[];
  spends: { nullifierHash: string; value: string; newCommitment: string; block: number; tx: string }[];
  ragequits: { commitment: string; label: string; value: string; block: number; tx: string }[];
  leaves: string[];
  swapOutputs: string[];
};
export type EventFeed = { live: boolean; block: number; labels: string[]; pools: Record<string, PoolFeed> };

export function shape(events: Ev[], block: number): EventFeed {
  const symbolOf = new Map(Object.entries(CONTRACTS.pools).map(([s, a]) => [a.toLowerCase(), s]));
  const pools: Record<string, PoolFeed> = Object.fromEntries(ASSETS.map((a) => [a.symbol, { deposits: [], spends: [], ragequits: [], leaves: [], swapOutputs: [] }]));
  const labels: string[] = [];
  for (const e of events) {
    const a = e.args;
    const at = { block: e.block, tx: e.tx };
    const p = pools[symbolOf.get(e.address) ?? ""];
    if (p) {
      if (e.name === "Deposited") p.deposits.push({ commitment: String(a._commitment), label: String(a._label), value: String(a._value), precommitment: String(a._precommitmentHash), exit: String(a._depositor), ...at });
      else if (e.name === "Withdrawn") p.spends.push({ nullifierHash: String(a._spentNullifier), value: String(a._value), newCommitment: String(a._newCommitment), ...at });
      else if (e.name === "Ragequit") p.ragequits.push({ commitment: String(a._commitment), label: String(a._label), value: String(a._value), ...at });
      else if (e.name === "LeafInserted") p.leaves.push(String(a._leaf));
    } else if (e.address === CONTRACTS.vault.toLowerCase()) {
      if (e.name === "LabelsApproved") labels.push(...(a.labels as bigint[]).map(String));
      else if (e.name === "NoteDeposited" && String(a.payer).toLowerCase() === CONTRACTS.executor.toLowerCase()) pools[byAddress(String(a.asset))?.symbol ?? ""]?.swapOutputs.push(String(a.label));
    }
  }
  return { live: contractsLive(), block, labels, pools };
}

/** Public counts per asset, from the same events. */
export function countsOf(feed: EventFeed, events: Ev[]) {
  const approved = new Set(feed.labels);
  const payers = new Map<string, Set<string>>();
  for (const e of events) if (e.name === "NoteDeposited") {
    const s = byAddress(String(e.args.asset))?.symbol ?? "";
    payers.set(s, (payers.get(s) ?? new Set()).add(String(e.args.payer).toLowerCase()));
  }
  return Object.fromEntries(
    Object.entries(feed.pools).map(([s, p]) => {
      const gone = new Set(p.ragequits.map((r) => r.label));
      const outputs = new Set(p.swapOutputs);
      return [s, {
        deposits: p.deposits.filter((d) => !outputs.has(d.label)).length,
        fromSwaps: p.swapOutputs.length,
        inSet: p.deposits.filter((d) => approved.has(d.label) && !gone.has(d.label)).length,
        waiting: p.deposits.filter((d) => !approved.has(d.label) && !gone.has(d.label)).length,
        ragequits: p.ragequits.length,
        spends: p.spends.length,
        payers: [...(payers.get(s) ?? [])].filter((x) => x !== CONTRACTS.executor.toLowerCase()).length,
      }];
    }),
  );
}
