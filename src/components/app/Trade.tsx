"use client";

import { useEffect, useMemo, useState } from "react";
import type { Abi } from "viem";
import { bySymbol } from "@/config/assets";
import { CONTRACTS, assertOpen, depositsOpen } from "@/config/contracts";
import { EXECUTOR_ABI, V3_POOL_ABI } from "@/lib/abi";
import { EXIT_FEE, TRADE_FEE, exact, parseAmount, pathOfSwap, show } from "@/lib/app/amounts";
import { freshFeed, makeExit, makeSwap, poolEvents, relayerInfo, sendToRelayer, swapResult, tryCall, type RelayerInfo } from "@/lib/app/orders";
import { LowerQuote, freshQuote, quote, type Quote } from "@/lib/app/quote";
import { read, waitForReceipt } from "@/lib/client";
import { RELAYER_URL, STOCK_HOURS } from "@/lib/copy";
import { assertUnused, entrySecrets, exitAddress, open, type Note } from "@/lib/zk/notes";
import { useNotes } from "@/components/app/NotesProvider";
import { Amount, AssetPicker, Closed, Field, Lines, Status, logoOf, useAction } from "@/components/app/ui";
import { useWallet } from "@/components/wallet/WalletProvider";

type Hex = `0x${string}`;

function useRelayer() {
  const [info, setInfo] = useState<RelayerInfo | null>(null);
  useEffect(() => {
    if (!RELAYER_URL) return;
    const ask = () => void relayerInfo(RELAYER_URL).then(setInfo);
    ask();
    const t = setInterval(ask, 30_000); // its fee follows the gas
    return () => clearInterval(t);
  }, []);
  return info;
}

/** Which note pays. One note per transaction: spending two together would tell everyone they belong together. */
function NotePicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const n = useNotes();
  const list = open(n.notes).filter((x) => x.approved);
  const waiting = open(n.notes).length - list.length;
  return (
    <div>
      <p className="ob-k mb-2">Pay with one note</p>
      {list.length === 0 ? <p className="ob-body">No note is ready.</p> : null}
      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2" role="radiogroup" aria-label="Pay with one note" data-testid="note-picker">
        {list.map((x) => (
          <button key={String(x.commitment)} type="button" role="radio" aria-checked={value === String(x.commitment)} className="ob-choice wide" onClick={() => onChange(String(x.commitment))} data-asset={x.asset}>
            { }
            <img src={logoOf(x.asset)} alt="" width={20} height={20} />
            <span className="min-w-0 truncate">
              {show(x.value, bySymbol(x.asset)!.decimals)} {x.asset}
            </span>
          </button>
        ))}
      </div>
      {waiting ? <p className="mt-2 text-[13px] text-[var(--color-muted)]">{waiting} more waiting for the publisher&apos;s check.</p> : null}
    </div>
  );
}

function SenderNote({ relay, on, set }: { relay: RelayerInfo | null; on: boolean; set: (b: boolean) => void }) {
  if (!relay)
    return (
      <p className="ob-warn" data-testid="sender-note">
        No relayer can send this right now, so the wallet connected here sends the transaction and is public as its sender. Anyone can link it to this trade. Connect a fresh wallet that never touched your deposits.
      </p>
    );
  return (
    <label className="flex items-start gap-3 text-[14px] leading-[19px]">
      <input type="checkbox" className="mt-0.5" checked={on} onChange={(e) => set(e.target.checked)} data-testid="use-relayer" />
      <span>Let the relayer send it, so no wallet of yours appears. The relayer learns your IP address and the order, and its fee comes out of the note.</span>
    </label>
  );
}

export function Trade() {
  const n = useNotes();
  const w = useWallet();
  const found = useRelayer();
  const [id, setId] = useState("");
  const [out, setOut] = useState("NVDA");
  const [text, setText] = useState("");
  const [slip, setSlip] = useState("1");
  const [cross, setCross] = useState(false);
  const [viaRelay, setVia] = useState(true);
  const [lower, setLower] = useState<{ key: string; now: Quote } | null>(null);
  const { log, run, busy } = useAction();
  const note = n.notes.find((x) => String(x.commitment) === id && x.spent === "no") as Note | undefined;
  const a = note ? bySymbol(note.asset)! : null;
  const target = note && out === note.asset ? (note.asset === "USDG" ? "NVDA" : "USDG") : out;
  const b = bySymbol(target)!;
  const amount = a ? parseAmount(text, a.decimals) : null;
  // Without a current price for this asset the relayer names no fee and takes no order; then the sender warning is shown instead.
  const relay = found && (!a || found.fees[a.symbol]) ? found : null;
  const useRelay = Boolean(relay && viaRelay);
  const relayFee = useRelay && a ? BigInt(relay!.fees[a.symbol] ?? "0") : 0n;
  const price = useMemo(() => (s: string) => { const p = n.state?.assets.find((x) => x.symbol === s)?.poolPrice; return p ? BigInt(p) : null; }, [n.state]);
  const bps = BigInt(Math.round((Number(slip) || 0) * 100));
  const ask = a && amount ? { a, b, amount, relayFee, bps } : null;
  // A newer, lower number from a refused click replaces the snapshot's until the order changes.
  const key = `${id} ${target} ${amount} ${bps} ${useRelay}`;
  const shown = lower?.key === key ? lower.now : ask ? quote(ask, price) : null;
  const est = shown?.est ?? null;
  const least = shown?.least ?? null;
  const ready = note && amount && amount > 0n && amount <= note.value && least && (useRelay || w.onChain);

  const go = () =>
    run(async (say) => {
      assertOpen();
      const master = n.master!;
      const scope = BigInt(n.state!.assets.find((x) => x.symbol === target)!.scope!);
      say("Choosing a fresh note number");
      const feed = await freshFeed();
      const index = Math.max(n.next[target] ?? 0, n.records.reduce((m, r) => (r.scope === scope.toString() ? Math.max(m, r.index + 1) : m), 0));
      const pre = entrySecrets(master, scope, index).precommitment;
      assertUnused(pre, index, poolEvents(feed.pools[target]), n.records, scope);
      const exit = exitAddress(master, scope, index);
      if (cross) await Promise.all([a!, b].map((t) => read({ to: CONTRACTS.executor, abi: EXECUTOR_ABI as Abi, fn: "checkCrossPrice", args: [t.address] }))).catch(() => undefined);
      say("Reading the price again");
      const fresh = await freshQuote(ask!, least!, async (pool) => (await read<readonly [bigint]>({ to: pool, abi: V3_POOL_ABI as Abi, fn: "slot0" }))[0]).catch((e) => {
        if (e instanceof LowerQuote) setLower({ key, now: e.now });
        throw e;
      });
      // Written down before the order leaves this page: an order that lands late still belongs to this number.
      n.write({ scope: scope.toString(), index, exit });
      const { order, call } = await makeSwap({ note: note!, amount: amount!, out: target, minOut: fresh.least, path: pathOfSwap(a!, b), precommitment: pre, exit, allowCross: cross, relayer: useRelay ? relay!.relayer : undefined, relayFee }, master, say);
      let hash: string;
      if (useRelay) {
        say(cross ? `Handed to the relayer, which looks ${relay!.crossWindowSec} seconds for an opposite order` : "Handed to the relayer");
        hash = await sendToRelayer(RELAYER_URL, "swap", order, cross);
      } else {
        say("Trying the order against the chain");
        const got = swapResult(await tryCall(w.address!, call));
        say(`It brings ${show(got, b.decimals)} ${b.symbol}. Confirm in your wallet`);
        hash = await w.sendTransaction(call);
      }
      say("Waiting for the block");
      if (!(await waitForReceipt(hash)).ok) throw new Error("The trade failed on chain. Your note was not spent.");
      n.refresh();
      setText("");
      setId("");
      setLower(null);
      return { line: `Traded ${exact(amount!, a!.decimals)} ${a!.symbol}. The ${b.symbol} is a new note of yours.`, tx: hash };
    });

  return (
    <div className="grid gap-6">
      <Closed />
      <NotePicker value={id} onChange={setId} />
      <Field label="Amount" hint={note ? `Up to ${exact(note.value, a!.decimals)} ${a!.symbol}. The rest stays yours as a change note.` : undefined}>
        <Amount value={text} onChange={setText} symbol={a?.symbol ?? ""} testid="trade-amount" max={note ? () => setText(exact(note.value, a!.decimals)) : undefined} />
      </Field>
      <AssetPicker label="For" value={target} onChange={setOut} exclude={note?.asset} testid="trade-out" />
      <Field label="Accept at most this much less, in percent" hint="Up to 3. The contract refuses anything further from the Chainlink price than 3% anyway.">
        <input className="ob-field max-w-[140px]" inputMode="decimal" value={slip} onChange={(e) => setSlip(e.target.value)} data-testid="trade-slip" />
      </Field>
      <label className="flex items-start gap-3 text-[14px] leading-[19px]">
        <input type="checkbox" className="mt-0.5" checked={cross} onChange={(e) => setCross(e.target.checked)} data-testid="trade-cross" />
        <span>Allow matching with an opposite order at the Chainlink price. Off by default; it needs a price under an hour old, so it mostly works in market hours.</span>
      </label>
      <Lines
        rows={[
          ["About", est ? `${show(est, b.decimals)} ${b.symbol}` : "n/a"],
          ["At least", least ? `${show(least, b.decimals)} ${b.symbol}` : "n/a"],
          ["OBLUM fee 0.025%", amount && a ? `${show(TRADE_FEE(amount), a.decimals, 6)} ${a.symbol}` : "n/a"],
          ...(useRelay && a ? ([["Relayer", `${show(relayFee, a.decimals)} ${a.symbol}, plus 0.5% of that`]] as [string, string][]) : []),
          ["Public", "Both assets, both amounts, the time and the sender"],
        ]}
      />
      <p className="ob-body" data-testid="stock-hours">{STOCK_HOURS}</p>
      <SenderNote relay={relay} on={viaRelay} set={setVia} />
      <button type="button" className="ob-pill main justify-self-start" disabled={busy || !depositsOpen() || !ready} onClick={go} data-testid="trade-go">
        Trade
      </button>
      <Status log={log} />
    </div>
  );
}

export function Leave() {
  const n = useNotes();
  const w = useWallet();
  const found = useRelayer();
  const [id, setId] = useState("");
  const [text, setText] = useState("");
  const [to, setTo] = useState("");
  const [eth, setEth] = useState(false);
  const [viaRelay, setVia] = useState(true);
  const { log, run, busy } = useAction();
  const note = n.notes.find((x) => String(x.commitment) === id && x.spent === "no");
  const a = note ? bySymbol(note.asset)! : null;
  const amount = a ? parseAmount(text, a.decimals) : null;
  // Without a current price for this asset the relayer names no fee and takes no order; then the sender warning is shown instead.
  const relay = found && (!a || found.fees[a.symbol]) ? found : null;
  const useRelay = Boolean(relay && viaRelay);
  const relayFee = useRelay && a ? BigInt(relay!.fees[a.symbol] ?? "0") : 0n;
  const valid = /^0x[0-9a-fA-F]{40}$/.test(to) && !/^0x0{40}$/.test(to);
  const paid = amount ? amount - EXIT_FEE(amount) - relayFee : 0n;
  const ready = note && amount && amount <= note.value && paid > 0n && valid && (useRelay || w.onChain);

  const go = () =>
    run(async (say) => {
      const { order, call } = await makeExit({ note: note!, amount: amount!, recipient: to as Hex, unwrap: eth && a!.symbol === "WETH", relayer: useRelay ? relay!.relayer : undefined, relayFee }, n.master!, say);
      if (!useRelay) {
        say("Trying the withdrawal against the chain");
        await tryCall(w.address!, call);
      }
      say(useRelay ? "Handed to the relayer" : "Confirm in your wallet");
      const hash = useRelay ? await sendToRelayer(RELAYER_URL, "exit", order) : await w.sendTransaction(call);
      say("Waiting for the block");
      if (!(await waitForReceipt(hash)).ok) throw new Error("The withdrawal failed on chain. Your note was not spent.");
      n.refresh();
      setText("");
      setId("");
      return { line: `Paid ${show(paid, a!.decimals)} ${a!.symbol}`, tx: hash };
    });

  return (
    <div className="grid gap-6">
      <NotePicker value={id} onChange={setId} />
      <Field label="Amount" hint={note ? `Up to ${exact(note.value, a!.decimals)} ${a!.symbol}` : undefined}>
        <Amount value={text} onChange={setText} symbol={a?.symbol ?? ""} testid="exit-amount" max={note ? () => setText(exact(note.value, a!.decimals)) : undefined} />
      </Field>
      <Field label="Pay to" hint="Public, together with the amount. An address you already use links the withdrawal to you.">
        <input className="ob-field ob-mono" spellCheck={false} placeholder="0x…" value={to} onChange={(e) => setTo(e.target.value.trim())} data-testid="exit-to" />
      </Field>
      {a?.symbol === "WETH" ? (
        <label className="flex items-center gap-3 text-[14px]">
          <input type="checkbox" checked={eth} onChange={(e) => setEth(e.target.checked)} data-testid="exit-eth" />
          Pay out as ETH
        </label>
      ) : null}
      <Lines
        rows={[
          ["Fee 0.5%", amount && a ? `${show(EXIT_FEE(amount), a.decimals, 6)} ${a.symbol}` : "n/a"],
          ["Arrives", paid > 0n && a ? `${show(paid, a.decimals)} ${a.symbol}` : "n/a"],
        ]}
      />
      <SenderNote relay={relay} on={viaRelay} set={setVia} />
      <button type="button" className="ob-pill main justify-self-start" disabled={busy || !ready} onClick={go} data-testid="exit-go">
        Withdraw
      </button>
      <Status log={log} />
    </div>
  );
}
