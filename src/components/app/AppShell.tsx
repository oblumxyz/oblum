"use client";

import Link from "next/link";
import { useState } from "react";
import { CHAIN } from "@/config/brand";
import { ASSETS } from "@/config/assets";
import { Deposit } from "@/components/app/Deposit";
import { KeysGate, KeysPanel } from "@/components/app/Keys";
import { NotesProvider, useNotes } from "@/components/app/NotesProvider";
import { Balance, NotesList } from "@/components/app/NotesList";
import { Leave, Trade } from "@/components/app/Trade";
import { Lines } from "@/components/app/ui";
import { useWalletModal } from "@/components/wallet/WalletButton";
import { useWallet } from "@/components/wallet/WalletProvider";
import { age, usd8 } from "@/lib/format";

const TABS = ["Deposit", "Trade", "Leave", "Notes", "Keys"] as const;

export function AppShell() {
  return (
    <NotesProvider>
      <Inner />
    </NotesProvider>
  );
}

function Inner() {
  const n = useNotes();
  const w = useWallet();
  const modal = useWalletModal();
  const [tab, setTab] = useState<(typeof TABS)[number]>("Deposit");
  const ready = Boolean(n.master && n.saved);
  return (
    <div className="ob-app" data-testid="app">
      <section className="ob-panel min-w-0 p-5 md:p-8">
        {!w.address ? (
          <div className="grid gap-5" data-testid="app-connect">
            <h2 className="ob-h3">Connect a wallet first</h2>
            <p className="ob-body">It pays for deposits and sends your transactions on {CHAIN.name}. Your notes are opened by separate keys, made in this browser in the next step.</p>
            <button type="button" className="ob-pill main justify-self-start" onClick={modal.open} data-testid="app-connect-btn">
              Connect wallet
            </button>
          </div>
        ) : !ready ? (
          <KeysGate />
        ) : (
          <>
            <div className="ob-tabs" role="tablist" aria-label="Actions">
              {TABS.map((t) => (
                <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} data-testid={`tab-${t}`}>
                  {t}
                </button>
              ))}
            </div>
            <div className="mt-7">
              {n.state && !n.state.live && tab !== "Keys" ? <NotLive /> : tab === "Deposit" ? <Deposit /> : tab === "Trade" ? <Trade /> : tab === "Leave" ? <Leave /> : tab === "Notes" ? <NotesList /> : <KeysPanel />}
            </div>
            {!w.onChain ? (
              <p className="ob-warn mt-6">
                Your wallet is on another network.{" "}
                <button type="button" className="ob-link" onClick={() => void w.switchNetwork()}>
                  Switch to {CHAIN.name}
                </button>
              </p>
            ) : null}
          </>
        )}
      </section>
      <aside className="grid content-start gap-3">
        {ready && n.state?.live ? (
          <div className="ob-panel p-5 md:p-6">
            <Balance />
          </div>
        ) : null}
        <div className="ob-panel p-5 md:p-6">
          <p className="ob-k">Notes sharing each pool</p>
          <p className="mt-2 text-[13px] leading-[17px] text-[var(--color-muted)]">Your trade can be any of these. A small number hides little.</p>
          <div className="mt-3">
            <Lines rows={ASSETS.map((a) => [a.symbol, <span key="v" data-testid={`set-${a.symbol}`}>{!n.state ? "n/a" : n.state.live ? String(n.state.assets.find((x) => x.symbol === a.symbol)?.counts?.inSet ?? "n/a") : "0, not open"}</span>])} />
          </div>
        </div>
        <div className="ob-panel p-5 md:p-6">
          <p className="ob-k">Chainlink prices</p>
          <div className="mt-3">
            <Lines
              rows={ASSETS.map((a) => {
                const s = n.state?.assets.find((x) => x.symbol === a.symbol);
                return [a.symbol, s?.price ? `${usd8(s.price)}, ${age(n.state!.at - s.priceAt!)} old` : "n/a"];
              })}
            />
          </div>
          {n.stateError || n.feedError ? <p className="ob-warn mt-3">{n.stateError ?? n.feedError}</p> : null}
        </div>
      </aside>
    </div>
  );
}

function NotLive() {
  return (
    <div className="grid gap-5" data-testid="app-not-live">
      <h2 className="ob-h3">Not open yet</h2>
      <p className="ob-body">The contracts are not deployed, so nothing can be deposited and this page will not ask your wallet for anything. Your keys are ready and will work once it opens.</p>
      <Lines rows={ASSETS.map((a) => [a.name, `${a.min} to ${a.max} ${a.symbol} per deposit at launch`])} />
      <Link href="/verify" className="ob-pill justify-self-start">
        Make a proof in this browser
      </Link>
    </div>
  );
}
