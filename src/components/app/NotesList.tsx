"use client";

import { useState } from "react";
import { ASSETS, bySymbol } from "@/config/assets";
import { explorerTx, shortAddress } from "@/config/brand";
import { show } from "@/lib/app/amounts";
import { makeRagequit, sendFromKey, transferCall, tryCall } from "@/lib/app/orders";
import { read, waitForReceipt } from "@/lib/client";
import { ERC20_ABI } from "@/lib/abi";
import { exitKey, open, totalOf, type Note } from "@/lib/zk/notes";
import { useNotes } from "@/components/app/NotesProvider";
import { Copyable, Status, logoOf, useAction } from "@/components/app/ui";
import { useWallet } from "@/components/wallet/WalletProvider";
import type { Abi } from "viem";

 
export function Balance() {
  const n = useNotes();
  const held = ASSETS.map((a) => ({ a, total: totalOf(n.notes.filter((x) => x.asset === a.symbol)) })).filter((x) => x.total > 0n);
  return (
    <div data-testid="balance">
      <p className="ob-k">Your notes</p>
      {held.length === 0 ? <p className="ob-v mt-2">Empty</p> : null}
      <ul className="mt-2 grid gap-2">
        {held.map(({ a, total }) => (
          <li key={a.symbol} className="flex items-baseline justify-between gap-4">
            <span className="flex items-center gap-2 self-center text-[14px] text-[var(--color-muted)]">
              <img src={a.logo} alt="" width={20} height={20} className="rounded" />
              {a.symbol}
            </span>
            <span className="ob-v" data-testid={`bal-${a.symbol}`}>
              {show(total, a.decimals)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function NotesList() {
  const n = useNotes();
  const live = open(n.notes);
  const gone = n.notes.filter((x) => x.spent !== "no" || x.value === 0n);
  return (
    <div className="grid gap-5">
      <p className="ob-body">Every note here was found by reading the public events with your keys. Ragequit takes a whole note back without any check, in public, to its exit address.</p>
      <ul className="ob-list" data-testid="notes-list">
        {live.length === 0 ? <li className="ob-body py-4">No notes yet.</li> : null}
        {live.map((x) => (
          <NoteRow key={String(x.commitment)} note={x} />
        ))}
      </ul>
      {n.copies.length ? (
        <div className="ob-warn" data-testid="copies">
          <p className="font-medium text-white">Not yours to spend</p>
          <p className="mt-1">Somebody deposited their own money under the same number as one of your notes. Both share one lock that opens once, so only your own note counts here. Your note is unaffected, and nobody else can open either.</p>
          <ul className="mt-2">
            {n.copies.map((c) => (
              <li key={String(c.label)}>
                {show(c.value, bySymbol(c.asset)!.decimals)} {c.asset},{" "}
                <a className="ob-link" href={explorerTx(c.tx)} target="_blank" rel="noreferrer">
                  {shortAddress(c.tx)}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {gone.length ? <p className="text-[13px] text-[var(--color-muted)]">{gone.length} spent earlier.</p> : null}
    </div>
  );
}

function NoteRow({ note }: { note: Note }) {
  const n = useNotes();
  const w = useWallet();
  const a = bySymbol(note.asset)!;
  const [openIt, setOpen] = useState(false);
  const [to, setTo] = useState("");
  const { log, run, busy } = useAction();
  const byWallet = w.address?.toLowerCase() === note.exit.toLowerCase();
  const quit = () =>
    run(async (say) => {
      const call = await makeRagequit(note, say);
      say("Trying it against the chain");
      await tryCall(note.exit, call);
      if (byWallet) {
        say("Confirm in your wallet");
        const hash = await w.sendTransaction(call);
        if (!(await waitForReceipt(hash)).ok) throw new Error("It failed on chain. The note is unchanged.");
        n.refresh();
        return { line: "Taken back to your wallet", tx: hash };
      }
      say("Signing with the exit key");
      const key = exitKey(n.master!, note.scope, note.index);
      const r = await sendFromKey(key, call);
      if (!r.ok) throw new Error("It failed on chain. The note is unchanged.");
      n.refresh();
      say("Moving it on to your address");
      const held = await read<bigint>({ to: a.address, abi: ERC20_ABI as Abi, fn: "balanceOf", args: [note.exit] });
      const t = await sendFromKey(key, transferCall(a.address, to as `0x${string}`, held));
      return { line: t.ok ? "Taken back and paid out" : "Taken back; it is on the exit address", tx: t.hash };
    });
  const canKey = note.derivedExit && /^0x[0-9a-fA-F]{40}$/.test(to);
  return (
    <li className="py-4" data-testid="note-row" data-asset={note.asset}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-3">
          <img src={logoOf(note.asset)} alt="" width={28} height={28} className="rounded-md" />
          <span className="min-w-0">
            <span className="block text-[16px]">
              {show(note.value, a.decimals)} {note.asset}
            </span>
            <span className="block text-[13px] text-[var(--color-muted)]" data-testid="note-state">
              {note.approved ? "In the private set" : "Waiting for the publisher's check"}
              {note.step ? ", change note" : ""}
            </span>
          </span>
        </span>
        <button type="button" className="ob-mini" aria-expanded={openIt} onClick={() => setOpen((v) => !v)} data-testid="note-more">
          Ragequit
        </button>
      </div>
      {openIt ? (
        <div className="mt-4 grid gap-4 rounded-2xl bg-[var(--color-card)] p-4">
          <p className="ob-body">
            Takes the whole note out in public and links it to its {note.step ? "original entry" : "entry"}. {note.swapOutput ? "This note came from a trade, so the 0.5% exit fee applies." : "This is an original deposit, so there is no fee."}
          </p>
          {byWallet ? null : note.derivedExit ? (
            <>
              <p className="ob-body">The exit address below belongs to your keys and must send this itself, so it needs a little ETH for gas. The wallet you fund it from becomes linked to the note.</p>
              <Copyable text={note.exit} />
              <input className="ob-field ob-mono" placeholder="Then pay out to 0x…" value={to} onChange={(e) => setTo(e.target.value.trim())} data-testid="quit-to" aria-label="Pay out to" />
            </>
          ) : (
            <p className="ob-body">Only the wallet that deposited can do this: {shortAddress(note.exit)}. Connect it.</p>
          )}
          <button type="button" className="ob-pill sm justify-self-start" disabled={busy || !(byWallet || canKey)} onClick={quit} data-testid="quit-go">
            Ragequit this note
          </button>
          <Status log={log} />
        </div>
      ) : null}
    </li>
  );
}
