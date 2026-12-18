"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { ASSETS } from "@/config/assets";
import { storageKey } from "@/config/storage";
import { useLocalStore } from "@/components/wallet/useLocalStore";
import { useWallet } from "@/components/wallet/WalletProvider";
import { poolEvents } from "@/lib/app/orders";
import type { EventFeed } from "@/lib/server/events";
import type { State } from "@/lib/server/state";
import { useJson } from "@/lib/useJson";
import { seal, unseal, type Sealed } from "@/lib/zk/backup";
import { H2 } from "@/lib/zk/field";
import { recover, type Copy, type Note, type Record_ } from "@/lib/zk/notes";

/*
 * The visitor's keys and notes. The master number is in memory only while unlocked; the browser stores it encrypted. The list of
 * used note numbers is stored in the clear: it holds no secret, and it must survive a closed tab.
 */
type Book = Record<string, Record_[]>;
type Ctx = {
  state: State | null;
  stateError: string | null;
  feed: EventFeed | null;
  feedError: string | null;
  sealed: Sealed | null;
  saved: boolean;
  master: bigint | null;
  notes: Note[];
  copies: Copy[];
  next: Record<string, number>;
  records: Record_[];
  create: (master: bigint, password: string) => Promise<Sealed>;
  restore: (file: unknown, password: string) => Promise<void>;
  unlock: (password: string) => Promise<void>;
  lock: () => void;
  forget: () => void;
  markSaved: () => void;
  /** Writes a used note number down. Called before anything is sent. */
  write: (r: Record_) => void;
  /** Takes a number back. Only for a request the wallet declined: nothing was signed, so nothing can land later. */
  release: (scope: string, index: number) => void;
  label: (scope: string, index: number, label: string) => void;
  refresh: () => void;
};
const NotesContext = createContext<Ctx | null>(null);

export function NotesProvider({ children }: { children: React.ReactNode }) {
  const w = useWallet();
  const [sealed, setSealed] = useLocalStore<Sealed | null>(storageKey("keys"), null);
  const [saved, setSaved] = useLocalStore<boolean>(storageKey("saved"), false);
  const [book, setBook] = useLocalStore<Book>(storageKey("book"), {});
  const [master, setMaster] = useState<bigint | null>(null);
  const [bump, setBump] = useState(0);
  const state = useJson<State>("/api/state", 20_000);
  const live = state.data?.live ?? false;
  const feed = useJson<EventFeed>(live ? "/api/events" : null, 12_000, bump);

  const id = useMemo(() => (master ? H2(master, 9n).toString(16).slice(0, 12) : ""), [master]);
  const records = useMemo(() => (id ? (book[id] ?? []) : []), [book, id]);

  const found = useMemo(() => {
    const notes: Note[] = [];
    const copies: Copy[] = [];
    const next: Record<string, number> = {};
    if (!master || !feed.data || !state.data) return { notes, copies, next };
    const labels = new Set(feed.data.labels);
    for (const a of ASSETS) {
      const scope = state.data.assets.find((x) => x.symbol === a.symbol)?.scope;
      if (!scope) continue;
      const r = recover({ master, asset: a.symbol, scope: BigInt(scope), events: poolEvents(feed.data.pools[a.symbol]), labels, records, wallet: w.address });
      notes.push(...r.notes);
      copies.push(...r.copies);
      next[a.symbol] = r.nextIndex;
    }
    return { notes, copies, next };
  }, [master, feed.data, state.data, records, w.address]);

  const edit = useCallback((f: (l: Record_[]) => Record_[]) => setBook((b) => ({ ...b, [id]: f(b[id] ?? []) })), [id, setBook]);
  const value: Ctx = {
    state: state.data, stateError: state.error, feed: feed.data, feedError: feed.error, sealed, saved: Boolean(saved), master, ...found, records,
    create: async (m, password) => {
      const s = await seal(m, password);
      setSealed(s);
      setSaved(false);
      setMaster(m);
      return s;
    },
    restore: async (file, password) => {
      const m = await unseal(file, password);
      setSealed(file as Sealed);
      setSaved(true);
      setMaster(m);
    },
    unlock: async (password) => setMaster(await unseal(sealed, password)),
    lock: () => setMaster(null),
    forget: () => {
      setMaster(null);
      setSealed(null);
      setSaved(false);
    },
    markSaved: () => setSaved(true),
    write: (r) => edit((l) => [...l, r]),
    release: (scope, index) => edit((l) => l.filter((r) => !(r.scope === scope && r.index === index))),
    label: (scope, index, label) => edit((l) => l.map((r) => (r.scope === scope && r.index === index ? { ...r, label } : r))),
    // Asked twice: the server may still hold the list from just before the transaction.
    refresh: () => {
      setBump((b) => b + 1);
      setTimeout(() => setBump((b) => b + 1), 4_000);
    },
  };
  return <NotesContext.Provider value={value}>{children}</NotesContext.Provider>;
}

export function useNotes() {
  const c = useContext(NotesContext);
  if (!c) throw new Error("NotesProvider is missing");
  return c;
}
