"use client";

import { useState } from "react";
import { encodeFunctionData, type Abi } from "viem";
import { bySymbol } from "@/config/assets";
import { CONTRACTS, assertOpen, depositsOpen } from "@/config/contracts";
import { ERC20_ABI, FACTORY_ABI, ONE_TIME_ABI, VAULT_ABI } from "@/lib/abi";
import { EXIT_FEE, exact, parseAmount, show } from "@/lib/app/amounts";
import { freshFeed, poolEvents, sendFromKey } from "@/lib/app/orders";
import { factoryMatches, heldBy, oneTimeAddress } from "@/lib/app/onetime";
import { read, waitForReceipt } from "@/lib/client";
import { assertUnused, entrySecrets, exitAddress, exitKey } from "@/lib/zk/notes";
import { useNotes } from "@/components/app/NotesProvider";
import { Amount, AssetPicker, Closed, Copyable, Field, Lines, Status, useAction } from "@/components/app/ui";
import { useWallet } from "@/components/wallet/WalletProvider";

type Hex = `0x${string}`;
const declined = (e: unknown) => (e as { code?: number } | null)?.code === 4001 || /declined in the wallet/i.test((e as Error)?.message ?? "");

export function Deposit() {
  const n = useNotes();
  const w = useWallet();
  const [symbol, setSymbol] = useState("USDG");
  const [text, setText] = useState("");
  const [way, setWay] = useState<"wallet" | "address">("wallet");
  const { log, run, busy } = useAction();
  const a = bySymbol(symbol)!;
  const s = n.state?.assets.find((x) => x.symbol === symbol);
  const amount = parseAmount(text, a.decimals);
  const fits = amount !== null && s?.min && s.max && amount >= BigInt(s.min) && amount <= BigInt(s.max);

  /** Takes the next note number, checks it was never used, and writes it down before anything is sent. */
  async function take(exit: (index: number) => Hex) {
    const scope = BigInt(s!.scope!);
    const feed = await freshFeed();
    const index = Math.max(n.next[symbol] ?? 0, n.records.reduce((m, r) => (r.scope === scope.toString() ? Math.max(m, r.index + 1) : m), 0));
    const secrets = entrySecrets(n.master!, scope, index);
    assertUnused(secrets.precommitment, index, poolEvents(feed.pools[symbol]), n.records, scope);
    const to = exit(index);
    n.write({ scope: scope.toString(), index, exit: to });
    return { scope, index, pre: secrets.precommitment, exit: to };
  }

  const fromWallet = () =>
    run(async (say) => {
      assertOpen();
      say("Choosing a fresh note number");
      const t = await take(() => w.address as Hex);
      let signed = false;
      try {
        const have = await read<bigint>({ to: a.address, abi: ERC20_ABI as Abi, fn: "allowance", args: [w.address, CONTRACTS.vault] });
        if (have < amount!) {
          say(`Approve exactly ${text} ${symbol} in your wallet`);
          const h = await w.sendTransaction({ to: a.address, data: encodeFunctionData({ abi: ERC20_ABI, functionName: "approve", args: [CONTRACTS.vault as Hex, amount!] }) });
          if (!(await waitForReceipt(h)).ok) throw new Error("The approval failed on chain.");
        }
        say("Confirm the deposit in your wallet");
        const hash = await w.sendTransaction({ to: CONTRACTS.vault, data: encodeFunctionData({ abi: VAULT_ABI, functionName: "deposit", args: [a.address, amount!, t.pre, t.exit] }) });
        signed = true;
        say("Waiting for the block");
        const r = await waitForReceipt(hash);
        if (!r.ok) throw new Error("The deposit failed on chain. Your tokens did not move.");
        n.refresh();
        setText("");
        return { line: "Deposited. The note waits for the publisher's check before it can trade privately; you can take it back at any time.", tx: hash };
      } catch (e) {
        if (!signed && declined(e)) n.release(t.scope.toString(), t.index);
        throw e;
      }
    });

  const makeAddress = () =>
    run(async (say) => {
      assertOpen();
      say("Making an address for one note");
      if (!(await factoryMatches(CONTRACTS.factory))) throw new Error("The factory on the chain does not match this site's code, so no address is shown.");
      await take((i) => exitAddress(n.master!, BigInt(s!.scope!), i));
      return { line: "The address is listed below. Send one transfer to it." };
    });

  return (
    <div className="grid gap-6">
      <Closed>Your keys and backup work now, and leaving is never closed.</Closed>
      <AssetPicker label="Asset" value={symbol} onChange={setSymbol} testid="dep-asset" />
      <div className="ob-tabs max-w-[420px]" role="tablist" aria-label="How to deposit">
        <button type="button" role="tab" aria-selected={way === "wallet"} onClick={() => setWay("wallet")}>
          From this wallet
        </button>
        <button type="button" role="tab" aria-selected={way === "address"} onClick={() => setWay("address")} data-testid="dep-onetime-tab">
          To a one-time address
        </button>
      </div>
      {way === "wallet" ? (
        <>
          <Field label="Amount" hint={s?.min && s.max ? `Between ${exact(BigInt(s.min), a.decimals)} and ${exact(BigInt(s.max), a.decimals)} ${symbol} per deposit. Round amounts are harder to tell apart.` : undefined}>
            <Amount value={text} onChange={setText} symbol={symbol} testid="dep-amount" />
          </Field>
          <Lines
            rows={[
              ["Fee now", "None"],
              ["Fee when you leave", amount ? `0.5%, ${show(EXIT_FEE(amount), a.decimals)} ${symbol} for the whole note` : "0.5%"],
              ["Public", "This wallet, the amount and the time"],
            ]}
          />
          <button type="button" className="ob-pill main justify-self-start" disabled={busy || !depositsOpen() || !fits || !w.onChain || s?.closed === true} onClick={fromWallet} data-testid="dep-go">
            Deposit
          </button>
        </>
      ) : (
        <>
          <p className="ob-body">
            A plain transfer from an exchange or any wallet is enough; nothing needs approval there. Send one transfer of {s?.min ? exact(BigInt(s.min), a.decimals) : "…"} to {s?.max ? exact(BigInt(s.max), a.decimals) : "…"} {symbol} on Robinhood Chain. The sender and the amount are public, and so is whoever opens the address.
          </p>
          <button type="button" className="ob-pill main justify-self-start" disabled={busy || !depositsOpen() || !s?.scope} onClick={makeAddress} data-testid="onetime-make">
            Make an address
          </button>
        </>
      )}
      <Status log={log} />
      <OneTimeList symbol={symbol} />
    </div>
  );
}

/*
 * One-time addresses. They are computed here from the keys; nothing is asked about them until the visitor presses Check on one, and
 * then about that one alone, because a list of addresses in one request would tell the relay that they belong together.
 */
function OneTimeList({ symbol }: { symbol: string }) {
  const n = useNotes();
  const [extra, setExtra] = useState(false);
  const scope = n.state?.assets.find((x) => x.symbol === symbol)?.scope;
  if (!scope || !n.master) return null;
  const S = BigInt(scope);
  const used = new Set(n.notes.filter((x) => x.asset === symbol).map((x) => x.index));
  const own = n.records.filter((r) => r.scope === scope && r.exit === exitAddress(n.master!, S, r.index)).map((r) => r.index);
  const next = n.next[symbol] ?? 0;
  const more = extra ? Array.from({ length: 10 }, (_, k) => k + Math.max(0, next - 5)) : [];
  const list = [...new Set([...own, ...more])].filter((i) => !used.has(i)).sort((x, y) => x - y);
  return (
    <div className="border-t border-[var(--color-line)] pt-5" data-testid="onetime-list">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="ob-k">One-time addresses for {symbol}</p>
        <button type="button" className="ob-mini" onClick={() => setExtra((v) => !v)}>
          {extra ? "Show fewer" : "Show more after a restore"}
        </button>
      </div>
      {list.length === 0 ? <p className="ob-body mt-3">None open.</p> : <p className="mt-3 text-[13px] leading-[17px] text-[var(--color-muted)]">Check asks the chain about that one address. Its operator and this site&apos;s relay see the address and your IP, so leave time between two checks if they should not be connected.</p>}
      {list.length && !depositsOpen() ? <p className="ob-warn mt-3">Do not send tokens to these addresses while deposits are closed. If one already holds some, Check shows a way to take them back.</p> : null}
      <ul className="ob-list mt-2">
        {list.map((i) => (
          <OneTimeRow key={`${symbol}${i}`} symbol={symbol} scope={S} index={i} />
        ))}
      </ul>
    </div>
  );
}

function OneTimeRow({ symbol, scope, index }: { symbol: string; scope: bigint; index: number }) {
  const n = useNotes();
  const w = useWallet();
  const a = bySymbol(symbol)!;
  const { log, run, busy } = useAction();
  const [held, setHeld] = useState<bigint | null>(null);
  const master = n.master!;
  const exit = exitAddress(master, scope, index);
  const pre = entrySecrets(master, scope, index).precommitment;
  const at = oneTimeAddress(CONTRACTS.factory as Hex, CONTRACTS.vault as Hex, a.address, pre, exit);
  const args = [a.address, pre, exit] as const;

  const look = () =>
    run(async (say) => {
      say("Reading this address");
      const v = await heldBy(a.address, at);
      setHeld(v);
      return { line: v > 0n ? `It holds ${show(v, a.decimals)} ${symbol}` : `No ${symbol} on it yet` };
    });
  const collect = () =>
    run(async (say) => {
      assertOpen();
      say("Confirm in your wallet");
      const hash = await w.sendTransaction({ to: CONTRACTS.factory, data: encodeFunctionData({ abi: FACTORY_ABI, functionName: "collect", args }) });
      if (!(await waitForReceipt(hash)).ok) throw new Error("It failed on chain. The tokens are still on the address.");
      n.refresh();
      return { line: "The transfer is a note now", tx: hash };
    });
  const rescue = () =>
    run(async (say) => {
      const to = window.prompt("Send the tokens on this address to which address? The exit address of the note signs this and needs a little ETH.", "");
      if (!to || !/^0x[0-9a-fA-F]{40}$/.test(to)) throw new Error("A destination address is needed.");
      say("Opening the address, confirm in your wallet");
      const h = await w.sendTransaction({ to: CONTRACTS.factory, data: encodeFunctionData({ abi: FACTORY_ABI, functionName: "open", args }) });
      await waitForReceipt(h);
      say("Signing with the exit key");
      const r = await sendFromKey(exitKey(master, scope, index), { to: at, data: encodeFunctionData({ abi: ONE_TIME_ABI, functionName: "rescue", args: [a.address, to as Hex] }) });
      return { line: r.ok ? "Returned" : "It failed on chain", tx: r.hash };
    });
  return (
    <li className="grid gap-3 py-4" data-testid="onetime-row">
      <Copyable text={at} testid="onetime-address" />
      <div className="flex flex-wrap items-center gap-2.5">
        <button type="button" className="ob-mini" disabled={busy} onClick={look} data-testid="onetime-check">
          Check
        </button>
        {held ? (
          <>
            <button type="button" className="ob-mini" disabled={busy || !depositsOpen() || !w.onChain} onClick={collect} data-testid="onetime-collect">
              Turn into a note with this wallet
            </button>
            <button type="button" className="ob-mini" disabled={busy || !w.onChain} onClick={rescue}>
              Take it back
            </button>
          </>
        ) : null}
      </div>
      <Status log={log} />
    </li>
  );
}
