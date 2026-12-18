import { encodeAbiParameters, keccak256 } from "viem";
import { privateKeyToAddress } from "viem/accounts";
import { F, H2, H3, commitmentOf, nullifierHashOf } from "./field";

/*
 * Notes, derived and recovered. Everything here is plain arithmetic on one master number that never leaves the browser.
 *
 *   entry note   (a deposit or the result of a swap)  secrets = f(master, pool scope, index)
 *   change note  (what is left after a partial spend) secrets = f(master, label, step)
 *
 * An index is used for one note only. It is taken from the larger of what this browser has written down and what the chain
 * shows, and it is written down before anything is sent, so a transaction that looked lost but lands later still finds its
 * own secrets and no other note ever shares them.
 */

export type Secrets = { nullifier: bigint; secret: bigint; precommitment: bigint };

const PURPOSE = { entryNullifier: 1n, entrySecret: 2n, changeNullifier: 3n, changeSecret: 4n } as const;

function pair(a: bigint, b: bigint): Secrets {
  return { nullifier: a, secret: b, precommitment: H2(a, b) };
}
export function entrySecrets(master: bigint, scope: bigint, index: number): Secrets {
  return pair(H3(H2(master, PURPOSE.entryNullifier), scope, BigInt(index)), H3(H2(master, PURPOSE.entrySecret), scope, BigInt(index)));
}
export function changeSecrets(master: bigint, label: bigint, step: number): Secrets {
  return pair(H3(H2(master, PURPOSE.changeNullifier), label, BigInt(step)), H3(H2(master, PURPOSE.changeSecret), label, BigInt(step)));
}

/** Private key of the fresh exit address of one entry note. Only it can ragequit that note. */
export function exitKey(master: bigint, scope: bigint, index: number): `0x${string}` {
  return keccak256(encodeAbiParameters([{ type: "uint256" }, { type: "string" }, { type: "uint256" }, { type: "uint256" }], [master, "exit", scope, BigInt(index)]));
}
export const exitAddress = (master: bigint, scope: bigint, index: number) => privateKeyToAddress(exitKey(master, scope, index));

/** 32 random bytes as a number below the field order (251 bits kept, so there is no bias). */
export function masterFromBytes(bytes: Uint8Array): bigint {
  if (bytes.length !== 32) throw new Error("32 bytes are needed.");
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  return n >> 5n;
}
export const validMaster = (m: bigint) => m > 1n << 64n && m < F;

/* ---------- what the chain says ---------- */

export type DepositEvent = { commitment: bigint; label: bigint; value: bigint; precommitment: bigint; exit: string; block: number; tx: string };
export type SpendEvent = { nullifierHash: bigint; value: bigint; newCommitment: bigint; block: number; tx: string };
export type RagequitEvent = { commitment: bigint; label: bigint; value: bigint; block: number; tx: string };
export type PoolEvents = { deposits: DepositEvent[]; spends: SpendEvent[]; ragequits: RagequitEvent[]; leaves: bigint[]; swapOutputs: bigint[] };

/** What this browser wrote down before sending: which index, for which exit address, and the label once it is known. */
export type Record_ = { scope: string; index: number; exit: string; label?: string; payer?: string };

export type Note = {
  asset: string;
  scope: bigint;
  index: number;
  step: number;
  value: bigint;
  label: bigint;
  commitment: bigint;
  secrets: Secrets;
  exit: string;
  /** True when the exit address is the fresh one derived from the keys (a wallet's own address otherwise). */
  derivedExit: boolean;
  approved: boolean;
  swapOutput: boolean;
  spent: "no" | "spent" | "ragequit";
  tx: string;
  block: number;
};
/** A deposit somebody else made under a copied precommitment. Shown, never counted. */
export type Copy = { asset: string; scope: bigint; index: number; value: bigint; label: bigint; exit: string; tx: string };

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Among all deposits that carry one precommitment, the one that belongs to the owner. A copy shares the nullifier, so only one
 * can ever be spent. First the owner's own record decides (label, then exit address), then the exit address derived from the
 * keys or the connected wallet; only if nothing matches does the largest amount win. Ties go to the larger amount.
 */
export function chooseOwn(found: DepositEvent[], derivedExit: string, record?: Record_, wallet?: string | null): DepositEvent {
  const largest = (l: DepositEvent[]) => l.reduce((a, b) => (b.value > a.value ? b : a));
  if (record?.label) {
    const hit = found.filter((d) => d.label.toString() === record.label);
    if (hit.length) return largest(hit);
  }
  if (record) {
    const hit = found.filter((d) => same(d.exit, record.exit));
    if (hit.length) return largest(hit);
  }
  const own = found.filter((d) => same(d.exit, derivedExit) || (wallet ? same(d.exit, wallet) : false));
  return largest(own.length ? own : found);
}

/** How many unused note numbers in a row end a scan (a number is used up by an order that was signed but never landed). */
export const GAP = 100;

/** Rebuilds every note of one pool from the master number and public events alone. */
export function recover(args: { master: bigint; asset: string; scope: bigint; events: PoolEvents; labels: Set<string>; records?: Record_[]; wallet?: string | null }) {
  const { master, asset, scope, events, labels } = args;
  const records = (args.records ?? []).filter((r) => r.scope === scope.toString());
  const byPre = new Map<string, DepositEvent[]>();
  for (const d of events.deposits) {
    const k = d.precommitment.toString();
    byPre.set(k, [...(byPre.get(k) ?? []), d]);
  }
  const spends = new Map(events.spends.map((s) => [s.nullifierHash.toString(), s]));
  const quits = new Set(events.ragequits.map((r) => r.commitment.toString()));
  const outputs = new Set(events.swapOutputs.map(String));

  const notes: Note[] = [];
  const copies: Copy[] = [];
  const written = records.reduce((m, r) => Math.max(m, r.index), -1);
  let last = written;
  for (let index = 0, empty = 0; empty < GAP || index <= written; index++) {
    const first = entrySecrets(master, scope, index);
    const found = byPre.get(first.precommitment.toString());
    if (!found) {
      empty++;
      continue;
    }
    empty = 0;
    last = Math.max(last, index);
    const fresh = exitAddress(master, scope, index);
    const own = chooseOwn(found, fresh, records.find((r) => r.index === index), args.wallet);
    for (const d of found) if (d !== own) copies.push({ asset, scope, index, value: d.value, label: d.label, exit: d.exit, tx: d.tx });

    let note: Note = {
      asset, scope, index, step: 0, value: own.value, label: own.label, commitment: own.commitment, secrets: first, exit: own.exit,
      derivedExit: same(own.exit, fresh), approved: labels.has(own.label.toString()), swapOutput: outputs.has(own.label.toString()), spent: "no", tx: own.tx, block: own.block,
    };
    // Follow partial spends: each leaves a change note with the next pair of secrets.
    for (;;) {
      if (quits.has(note.commitment.toString())) {
        note.spent = "ragequit";
        break;
      }
      const s = spends.get(nullifierHashOf(note.secrets.nullifier).toString());
      if (!s) break;
      const value = note.value - s.value;
      const next = changeSecrets(master, note.label, note.step + 1);
      const commitment = commitmentOf(value, note.label, next.precommitment);
      notes.push({ ...note, spent: "spent" });
      if (value < 0n || commitment !== s.newCommitment) {
        // The spend was not made from this note (the copy was spent instead): nothing left to follow.
        note = { ...note, value: 0n, spent: "spent" };
        break;
      }
      note = { ...note, step: note.step + 1, value, commitment, secrets: next, tx: s.tx, block: s.block };
      if (value === 0n) {
        note.spent = "spent";
        break;
      }
    }
    if (note.value > 0n || note.step === 0) notes.push(note);
  }
  return { notes, copies, nextIndex: last + 1 };
}

/** Notes that can be used. Copies and spent notes are never part of it. */
export const open = (notes: Note[]) => notes.filter((n) => n.spent === "no" && n.value > 0n);
export const totalOf = (notes: Note[]) => open(notes).reduce((s, n) => s + n.value, 0n);

/** Refuses a precommitment that any deposit on chain or any record of this browser already used. */
export function assertUnused(precommitment: bigint, index: number, events: PoolEvents, records: Record_[], scope: bigint) {
  if (events.deposits.some((d) => d.precommitment === precommitment)) throw new Error("This note number is already on the chain. Refresh your notes and try again.");
  if (records.some((r) => r.scope === scope.toString() && r.index === index)) throw new Error("This note number was already used by an earlier order. Refresh your notes and try again.");
}
