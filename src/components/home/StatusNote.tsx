"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { contractsLive } from "@/config/contracts";
import { storageKey } from "@/config/storage";

const KEY = storageKey("note");

/* The corner card. It says the one thing a visitor must know today: nothing can be deposited yet, and why. */
export function StatusNote() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    let closed = false;
    try {
      closed = sessionStorage.getItem(KEY) === "1";
    } catch {
      // storage refused: show it
    }
    const t = setTimeout(() => setShow(!closed), 0);
    return () => clearTimeout(t);
  }, []);
  if (!show) return null;
  return (
    <aside className="ob-note" aria-label="Status" data-testid="status-note">
      <p className="text-[16px] font-medium leading-4">Not open yet</p>
      <p className="mt-2.5 text-[12px] leading-[15.6px] text-[var(--color-faint)]">{contractsLive() ? "The contracts are live and verified. Deposits open when the publisher, the program that approves them, is running." : "The contracts are written and tested, not deployed. There is nothing to deposit into today."}</p>
      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => {
            setShow(false);
            try {
              sessionStorage.setItem(KEY, "1");
            } catch {
              // closed for this view only
            }
          }}
        >
          Close
        </button>
        <Link href="/evidence">Details</Link>
      </div>
    </aside>
  );
}
