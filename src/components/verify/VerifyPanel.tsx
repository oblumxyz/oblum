"use client";

import Link from "next/link";
import { useState } from "react";
import { bySymbol } from "@/config/assets";
import { explorerAddress, explorerTx } from "@/config/brand";
import { CONTRACTS } from "@/config/contracts";
import { exact, show } from "@/lib/app/amounts";
import { freshFeed } from "@/lib/app/orders";
import type { TxCheck } from "@/lib/server/proofs";
import { prove } from "@/lib/zk/client";
import { commitmentOf } from "@/lib/zk/field";
import { commitmentSignals, type Groth16 } from "@/lib/zk/prove";
import { Field, Lines, Status, useAction } from "@/components/app/ui";

const TABS = [["tx", "Transaction"], ["proof", "Proof"], ["view", "Viewing file"]] as const;
const post = (url: string, body: unknown) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
/** The same proof about an amount one unit higher. */
const flip = (p: Groth16): Groth16 => ({ ...p, pubSignals: p.pubSignals.map((s, i) => (i === 2 ? (BigInt(s) + 1n).toString() : s)) });

export function VerifyPanel({ live, latest }: { live: boolean; latest: string | null }) {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>(latest ? "tx" : "proof");
  return (
    <div className="ob-panel p-5 md:p-8" data-testid="verify">
      <div className="ob-tabs max-w-[460px]" role="tablist" aria-label="What to check">
        {TABS.map(([k, t]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} data-testid={`vtab-${k}`}>
            {t}
          </button>
        ))}
      </div>
      <div className="mt-8">{tab === "tx" ? <TxTab live={live} latest={latest} /> : tab === "proof" ? <ProofTab live={live} /> : <ViewTab live={live} />}</div>
    </div>
  );
}

const KIND = { swap: "Private swap", cross: "Two orders matched", exit: "Withdrawal", ragequit: "Ragequit", deposit: "Deposit", other: "Not an OBLUM action" };

function TxTab({ live, latest }: { live: boolean; latest: string | null }) {
  const [hash, setHash] = useState("");
  const [res, setRes] = useState<TxCheck | null>(null);
  const [bent, setBent] = useState<boolean | null>(null);
  const { log, run, busy } = useAction();
  const check = (h: string) =>
    run(async (say) => {
      setRes(null);
      setBent(null);
      say("Reading the transaction and asking the verifier contract");
      const r = await post("/api/tx", { hash: h.trim() });
      const b = (await r.json()) as TxCheck & { error?: string };
      if (!r.ok) throw new Error(b.error ?? "It could not be checked.");
      setRes(b);
      if (b.proofs[0]) setBent(((await (await post("/api/verify", flip(b.proofs[0].proof))).json()) as { accepted?: boolean }).accepted ?? null);
      return { line: b.proofs.length ? (b.proofs.every((p) => p.accepted) ? "Every proof in it was accepted again" : "A proof in it was not accepted") : "No OBLUM proof in this transaction" };
    });
  if (!live)
    return (
      <div className="grid gap-4" data-testid="no-swap-yet">
        <h2 className="ob-h3">No real private swap exists yet</h2>
        <p className="ob-body max-w-[720px]">The contracts are not deployed, so there is no transaction to show. The first one will be checkable here with one click and without a wallet. Until then you can make a real proof in the next tab and have the same verifier code check it on Robinhood Chain.</p>
      </div>
    );
  const rows: [string, React.ReactNode][] = !res
    ? []
    : [
        ["What it is", KIND[res.kind]],
        ["Result on chain", `${res.ok ? "Succeeded" : "Failed"}, block ${res.block.toLocaleString("en-US")}`],
        ...res.proofs.flatMap((p, i): [string, React.ReactNode][] => [
          [`Proof ${i + 1}`, p.accepted ? "Accepted by the verifier contract" : "Not accepted"],
          ...(p.contextBound === null ? [] : ([["Bound to this exact order", p.contextBound ? "Yes" : "No"]] as [string, string][])),
          ["Mark of the spent note", <span key="s" className="ob-mono">{BigInt(p.spent).toString(16).padStart(64, "0")}</span>],
        ]),
        ...(bent === null ? [] : ([["The same proof with one number changed", bent ? "Accepted, which should not happen" : "Refused"]] as [string, string][])),
        ...res.trades.map((t): [string, string] => ["Traded", `${show(t.amountIn, bySymbol(t.tokenIn)?.decimals ?? 18)} ${t.tokenIn} for ${show(t.amountOut, bySymbol(t.tokenOut)?.decimals ?? 18)} ${t.tokenOut}`]),
        ...(res.marketSaw.length ? ([["Accounts Uniswap saw", <span key="m" className="ob-mono">{res.marketSaw.join(" ")}</span>]] as [string, React.ReactNode][]) : []),
        ["Sender of the transaction, public", <span key="f" className="ob-mono">{res.sender}</span>],
        ["Explorer", <a key="e" className="ob-link" href={explorerTx(res.hash)} target="_blank" rel="noreferrer">Open</a>],
      ];
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="ob-pill main" disabled={busy || !latest} onClick={() => check(latest!)} data-testid="verify-latest">
          Verify a real private swap
        </button>
        <span className="ob-body">{latest ? "Takes the newest one. No wallet needed." : "No private swap has been made yet."}</span>
      </div>
      <Field label="Or any transaction">
        <span className="flex flex-col gap-2.5 sm:flex-row">
          <input className="ob-field ob-mono" placeholder="0x…" spellCheck={false} value={hash} onChange={(e) => setHash(e.target.value)} data-testid="verify-hash" />
          <button type="button" className="ob-pill shrink-0" disabled={busy || !/^0x[0-9a-fA-F]{64}$/.test(hash.trim())} onClick={() => check(hash)} data-testid="verify-hash-go">
            Check
          </button>
        </span>
      </Field>
      <Status log={log} />
      {res ? (
        <div data-testid="tx-result">
          <Lines rows={rows} />
          <p className="ob-body mt-4">The transaction does not say which deposit the spent note came from. Amounts, times and the sender can still hint at it.</p>
        </div>
      ) : null}
    </div>
  );
}

function ProofTab({ live }: { live: boolean }) {
  const [text, setText] = useState("");
  const { log, run, busy } = useAction();
  const ask = async (p: unknown) => {
    const r = await post("/api/verify", p);
    const b = (await r.json()) as { accepted?: boolean; checkedBy?: string; error?: string };
    if (!r.ok) throw new Error(b.error ?? "It could not be checked.");
    return `${b.accepted ? "Accepted" : "Refused"} by ${b.checkedBy === "deployed" ? "the deployed verifier" : "the verifier code, run by a Robinhood Chain node"}`;
  };
  const make = () =>
    run(async (say) => {
      const rnd = () => crypto.getRandomValues(new Uint32Array(7)).reduce((n, x) => (n << 32n) | BigInt(x), 0n);
      const { proof, ms } = await prove("commitment", commitmentSignals({ value: 1_000_000n, label: rnd(), nullifier: rnd(), secret: rnd() }), (s) => say(s === "load" ? "Loading the proving files (3 MB, once)" : "Making the proof in this browser"));
      setText(JSON.stringify(proof, null, 1));
      say("Asking the verifier");
      return { line: `Made in ${(ms / 1000).toFixed(1)} s. ${await ask(proof)}.` };
    });
  const check = (change: boolean) =>
    run(async (say) => {
      let p: Groth16;
      try {
        p = JSON.parse(text) as Groth16;
      } catch {
        throw new Error("This is not valid JSON.");
      }
      say("Asking the verifier");
      return { line: `${change ? "With one number changed: " : ""}${await ask(change && p.pubSignals ? flip(p) : p)}.` };
    });
  return (
    <div className="grid gap-6">
      <div>
        <h2 className="ob-h3">Make a proof, or paste one</h2>
        <p className="ob-body mt-3 max-w-[760px]">The button makes a real ragequit proof about a made-up note, in this browser, with the published keys. It shows that the proof system works; it moves nothing and belongs to nobody.{live ? " The deployed verifier contract then answers it as a read: no transaction is sent, no gas is paid and nothing is written." : ""} Withdrawal proofs copied from a transaction work too.</p>
      </div>
      <div className="flex flex-wrap gap-2.5">
        <button type="button" className="ob-pill main" disabled={busy} onClick={make} data-testid="proof-make">
          Make a proof here
        </button>
        <button type="button" className="ob-pill" disabled={busy || !text} onClick={() => check(false)} data-testid="proof-check">
          Check it
        </button>
        <button type="button" className="ob-pill" disabled={busy || !text} onClick={() => check(true)} data-testid="proof-bend">
          Change one number and check
        </button>
      </div>
      <Status log={log} />
      {live ? (
        <div className="grid gap-1.5" data-testid="verifiers">
          {([["Ragequit proofs", CONTRACTS.commitmentVerifier], ["Withdrawal and trade proofs", CONTRACTS.withdrawalVerifier]] as const).map(([k, v]) => (
            <p key={v} className="ob-body">
              {k}:{" "}
              <a className="ob-link ob-mono" href={explorerAddress(v)} target="_blank" rel="noreferrer">
                {v}
              </a>
            </p>
          ))}
        </div>
      ) : null}
      <textarea className="ob-field ob-mono min-h-[220px]" spellCheck={false} aria-label="Proof as JSON" placeholder='{"pA":[…],"pB":[…],"pC":[…],"pubSignals":[…]}' value={text} onChange={(e) => setText(e.target.value)} data-testid="proof-text" />
    </div>
  );
}

type ViewNote = { asset: string; value: string; label: string; precommitment: string; nullifierHash: string };
function ViewTab({ live }: { live: boolean }) {
  const [rows, setRows] = useState<{ n: ViewNote; found: boolean; spent: boolean }[] | null>(null);
  const { log, run } = useAction();
  const open = (f: File | undefined) =>
    run(async (say) => {
      if (!f) throw new Error("Choose a file.");
      const v = JSON.parse(await f.text()) as { kind?: string; notes?: ViewNote[] };
      if (v.kind !== "oblum-view" || !Array.isArray(v.notes) || v.notes.length > 500) throw new Error("This is not an OBLUM viewing file.");
      if (!live) throw new Error("The contracts are not deployed yet, so there is nothing to compare it with.");
      say("Comparing with the public event list");
      // The whole public list is downloaded and compared here; the notes in the file are never sent anywhere.
      const feed = await freshFeed();
      const out = v.notes.map((n) => {
        const p = feed.pools[n.asset];
        const c = commitmentOf(BigInt(n.value), BigInt(n.label), BigInt(n.precommitment)).toString();
        return { n, found: Boolean(p?.leaves.includes(c)), spent: Boolean(p?.spends.some((s) => s.nullifierHash === n.nullifierHash) || p?.ragequits.some((r) => r.commitment === c)) };
      });
      setRows(out);
      return { line: `${out.filter((x) => x.found && !x.spent).length} of ${out.length} notes exist and are unspent` };
    });
  return (
    <div className="grid gap-6">
      <div>
        <h2 className="ob-h3">Open a viewing file</h2>
        <p className="ob-body mt-3 max-w-[760px]">Somebody gave you one to show what they hold. The file stays in this browser. The amounts are checked against the pools&apos; notes. Whether a note was spent rests on a number in the file that only its owner can vouch for.</p>
      </div>
      <input type="file" accept="application/json,.json" className="ob-field" aria-label="Viewing file" onChange={(e) => void open(e.target.files?.[0])} data-testid="view-input" />
      <Status log={log} />
      {rows ? <Lines rows={rows.map((r) => [`${exact(BigInt(r.n.value), bySymbol(r.n.asset)?.decimals ?? 18)} ${r.n.asset}`, r.found ? (r.spent ? "Exists, spent since" : "Exists, unspent") : "Not on the chain"])} /> : null}
      <p className="ob-body">
        You make such a file under Keys in the <Link className="ob-link" href="/app">app</Link>.
      </p>
    </div>
  );
}
