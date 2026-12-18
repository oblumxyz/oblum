"use client";

import { useState } from "react";
import { isAddress } from "@/config/brand";
import { ASSETS } from "@/config/assets";
import { storageKey } from "@/config/storage";
import { useLocalStore } from "@/components/wallet/useLocalStore";
import { useWallet } from "@/components/wallet/WalletProvider";
import { useWalletModal } from "@/components/wallet/WalletButton";
import { Field, Status, useAction } from "@/components/app/ui";
import { rpcCall, waitForReceipt } from "@/lib/client";
import { deployPlan, type Roles } from "@/lib/deployPlan";
import creation from "@/lib/contracts/creation.json";

type Saved = { from: string; nonce: number; roles: Roles; done: { name: string; tx: string; block: number }[] };
const FIELDS: [keyof Roles, string][] = [["owner", "Owner: proposes changes to the timelock, changes nothing directly"], ["publisher", "Publisher: adds checked deposits to the private set (use a separate key)"], ["insurance", "Insurance address, 25% of fees"], ["treasury", "Treasury address, 25% of fees"]];

/* Sends the plan step by step and remembers where it stopped, so a declined request or a reload continues instead of restarting. */
export function DeployPanel() {
  const w = useWallet();
  const modal = useWalletModal();
  const [roles, setRoles] = useState<Record<keyof Roles, string>>({ owner: "", publisher: "", insurance: "", treasury: "" });
  const [saved, setSaved] = useLocalStore<Saved | null>(storageKey("deploy"), null);
  const { log, run, busy } = useAction();
  const ok = FIELDS.every(([k]) => isAddress(roles[k])) && roles.publisher.toLowerCase() !== roles.owner.toLowerCase();
  const plan = saved ? deployPlan(creation, saved.from as `0x${string}`, saved.nonce, saved.roles) : null;

  const go = () =>
    run(async (say) => {
      const from = w.address!;
      const nonceOf = async () => Number(BigInt(await rpcCall<string>("eth_getTransactionCount", [from, "latest"])));
      let s: Saved = saved ?? { from, nonce: await nonceOf(), roles: roles as Roles, done: [] };
      if (s.from.toLowerCase() !== from.toLowerCase()) throw new Error(`Continue with the wallet that started: ${s.from}`);
      const { steps } = deployPlan(creation, s.from as `0x${string}`, s.nonce, s.roles);
      setSaved(s);
      for (let i = s.done.length; i < steps.length; i++) {
        const nonce = await nonceOf();
        if (nonce !== s.nonce + i) throw new Error(`The wallet sent another transaction (nonce ${nonce}, expected ${s.nonce + i}), so the addresses no longer fit. Start again with "Forget progress".`);
        const x = steps[i];
        say(`${i + 1} of ${steps.length}: ${x.name}. Confirm in your wallet`);
        const tx = await w.sendTransaction(x.contract ? { data: x.data } : { to: x.address, data: x.data });
        say(`${x.name}: waiting for the block`);
        const r = await waitForReceipt(tx, 300_000);
        if (!r.ok) throw new Error(`${x.name} failed on chain: ${tx}`);
        if (x.contract && r.contractAddress?.toLowerCase() !== x.address.toLowerCase()) throw new Error(`${x.name} landed at ${r.contractAddress}, expected ${x.address}`);
        s = { ...s, done: [...s.done, { name: x.name, tx, block: r.blockNumber }] };
        setSaved(s);
      }
      return { line: "All done. Copy the block below into src/config/contracts.ts" };
    });

  const finished = plan && saved!.done.length === plan.steps.length;
  return (
    <div className="mt-8 grid gap-6">
      {saved ? (
        <ol className="ob-list ob-panel px-5" data-testid="deploy-steps">
          {plan!.steps.map((x, i) => (
            <li key={x.name} className="flex flex-wrap justify-between gap-3 py-3 text-[14px]">
              <span>
                {i + 1}. {x.name}
              </span>
              <span className="ob-mono">{saved.done[i] ? saved.done[i].tx : x.address}</span>
            </li>
          ))}
        </ol>
      ) : (
        FIELDS.map(([k, t]) => (
          <Field key={k} label={t}>
            <input className="ob-field ob-mono" spellCheck={false} placeholder="0x…" value={roles[k]} onChange={(e) => setRoles((r) => ({ ...r, [k]: e.target.value.trim() }))} data-testid={`role-${k}`} />
          </Field>
        ))
      )}
      <div className="flex flex-wrap gap-2.5">
        <button type="button" className="ob-pill main" disabled={busy || Boolean(finished) || (Boolean(w.address) && !saved && !ok)} onClick={w.address ? go : modal.open} data-testid="deploy-go">
          {!w.address ? "Connect a wallet" : saved?.done.length ? "Continue" : "Deploy"}
        </button>
        {saved ? (
          <button type="button" className="ob-pill" disabled={busy} onClick={() => window.confirm("Forget the progress shown here? Contracts already on the chain stay there.") && setSaved(null)}>
            Forget progress
          </button>
        ) : null}
      </div>
      <Status log={log} />
      {finished ? (
        <pre className="ob-panel ob-mono overflow-x-auto p-5" data-testid="deploy-config">
          {JSON.stringify({ ...plan!.addresses, pools: Object.fromEntries(ASSETS.map((a) => [a.symbol, plan!.addresses.pools[a.symbol]])), deployBlock: saved!.done[0].block }, null, 2)}
        </pre>
      ) : null}
    </div>
  );
}
