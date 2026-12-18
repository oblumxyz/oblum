"use client";

import { useState } from "react";
import { BRAND, TOKEN, explorerToken } from "@/config/brand";
import { CheckIcon, CopyIcon } from "@/components/site/Icons";

/* The token address, copyable. Before launch it says TBA and copies nothing. */
export function CaPill({ testid = "ca-pill" }: { testid?: string }) {
  const [done, setDone] = useState(false);
  const live = TOKEN.isLive;
  return (
    <div className="inline-flex max-w-full min-w-0 items-center gap-3 rounded-[40px] border border-[var(--color-line)] bg-[var(--color-card)] py-1 pl-4 pr-1" data-testid={testid}>
      <span className="ob-k shrink-0">{BRAND.symbol} CA</span>
      <span className="ob-mono min-w-0 py-1.5">{live ? BRAND.ca : "TBA, not launched yet"}</span>
      {live ? (
        <>
          <button
            type="button"
            className="ob-iconbtn shrink-0"
            aria-label="Copy token address"
            data-testid="ca-copy"
            onClick={() => {
              navigator.clipboard?.writeText(BRAND.ca).then(() => {
                setDone(true);
                setTimeout(() => setDone(false), 1500);
              });
            }}
          >
            {done ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
          </button>
          <a className="ob-k ob-link shrink-0 pr-3" href={explorerToken(BRAND.ca)} target="_blank" rel="noreferrer">
            Explorer
          </a>
        </>
      ) : (
        <span className="w-2" />
      )}
    </div>
  );
}
