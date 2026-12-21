"use client";

import { useState } from "react";
import { ASSETS, bySymbol } from "@/config/assets";
import { explorerTx, shortAddress } from "@/config/brand";
import { closedReason } from "@/config/contracts";
import { CheckIcon, CopyIcon } from "@/components/site/Icons";
import { explain } from "@/lib/client";

 
export function AssetPicker({ value, onChange, label, exclude, testid }: { value: string; onChange: (s: string) => void; label: string; exclude?: string; testid: string }) {
  return (
    <div className="min-w-0">
      <p className="ob-k mb-2">{label}</p>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={label} data-testid={testid}>
        {ASSETS.filter((a) => a.symbol !== exclude).map((a) => (
          <button key={a.symbol} type="button" role="radio" aria-checked={value === a.symbol} onClick={() => onChange(a.symbol)} className="ob-choice" data-asset={a.symbol}>
            <img src={a.logo} alt="" width={20} height={20} />
            {a.symbol}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The plain reason why deposits and trades are closed; nothing while they are open. */
export function Closed({ children }: { children?: React.ReactNode }) {
  const why = closedReason();
  return why ? (
    <p className="ob-warn" data-testid="closed">
      {why} {children}
    </p>
  ) : null;
}

export function Field({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="ob-k mb-2 block">{label}</span>
      {children}
      {hint ? <span className="mt-2 block text-[13px] leading-[17px] text-[var(--color-muted)]">{hint}</span> : null}
    </label>
  );
}

export function Amount({ value, onChange, symbol, testid, max }: { value: string; onChange: (s: string) => void; symbol: string; testid: string; max?: () => void }) {
  return (
    <div className="relative">
      <input className="ob-field ob-amount" inputMode="decimal" autoComplete="off" placeholder="0" value={value} onChange={(e) => onChange(e.target.value)} data-testid={testid} />
      <span className="absolute right-3 top-1/2 flex -translate-y-1/2 items-center gap-2">
        {max ? (
          <button type="button" className="ob-mini" onClick={max}>
            Max
          </button>
        ) : null}
        <span className="text-[14px] text-[var(--color-muted)]">{symbol}</span>
      </span>
    </div>
  );
}

export type Log = { state: "idle" | "busy" | "done" | "fail"; line: string; tx?: string };
/** Runs one action at a time and says what it is doing. */
export function useAction() {
  const [log, setLog] = useState<Log>({ state: "idle", line: "" });
  const run = async (f: (say: (s: string) => void) => Promise<{ line: string; tx?: string }>) => {
    setLog({ state: "busy", line: "Working" });
    try {
      const r = await f((line) => setLog({ state: "busy", line }));
      setLog({ state: "done", ...r });
      return true;
    } catch (e) {
      setLog({ state: "fail", line: explain(e) });
      return false;
    }
  };
  return { log, run, busy: log.state === "busy" };
}
export function Status({ log }: { log: Log }) {
  if (log.state === "idle") return null;
  return (
    <div className={`ob-status ${log.state}`} role="status" aria-live="polite" data-testid="action-status" data-state={log.state}>
      {log.state === "busy" ? <span className="ob-work" aria-hidden /> : null}
      <span className="min-w-0">
        {log.line}
        {log.state === "busy" ? "…" : null}{" "}
        {log.tx ? (
          <a className="ob-link whitespace-nowrap" href={explorerTx(log.tx)} target="_blank" rel="noreferrer">
            {shortAddress(log.tx, 8, 6)}
          </a>
        ) : null}
      </span>
    </div>
  );
}

export function Lines({ rows }: { rows: [React.ReactNode, React.ReactNode][] }) {
  return (
    <dl className="ob-lines">
      {rows.map(([k, v], i) => (
        <div key={i}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Copyable({ text, testid }: { text: string; testid?: string }) {
  const [ok, setOk] = useState(false);
  return (
    <span className="flex min-w-0 items-start gap-2">
      <span className="ob-mono min-w-0 flex-1" data-testid={testid}>
        {text}
      </span>
      <button type="button" className="ob-iconbtn shrink-0" aria-label="Copy" onClick={() => navigator.clipboard?.writeText(text).then(() => { setOk(true); setTimeout(() => setOk(false), 1400); })}>
        {ok ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
      </button>
    </span>
  );
}
export const logoOf = (s: string) => bySymbol(s)?.logo ?? "";

export function saveFile(name: string, body: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(body, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5_000);
}
