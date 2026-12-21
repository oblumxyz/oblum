import { Suspense } from "react";
import { decodeFunctionData, type Abi } from "viem";
import { Block, PageHero, Rows } from "@/components/site/PageHero";
import { explorerTx } from "@/config/brand";
import { CONTRACTS, TIMELOCK_HOURS, contractsLive } from "@/config/contracts";
import { EXECUTOR_ABI, FEE_ABI, VAULT_ABI } from "@/lib/abi";
import { utc } from "@/lib/format";
import { rpcBatch } from "@/lib/feeds/rpc";
import { allEvents } from "@/lib/server/events";
import { unixNow } from "@/lib/time";
import { pageMeta } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const metadata = pageMeta({ path: "/timelock", title: "Timelock | OBLUM", description: "What the OBLUM team can change, what it cannot, and the six public hours every change waits." });

export default function TimelockPage() {
  return (
    <>
      <PageHero title={<>Six hours, <em>in public</em></>} lede="Every change is announced on the chain and can only happen six hours later. Not even the team can shorten that." />
      <Block title="What can change after six hours">
        <Rows
          items={[
            { title: "Deposit limits", body: "Smallest and largest deposit and the limit of each pool." },
            { title: "New assets", body: "A new pool can be opened. An existing pool cannot be replaced." },
            { title: "Price sources", body: "Which Chainlink feed and Uniswap pool is used for a token. A wrong one could allow worse fills, within the minimum you sealed in your own proof." },
            { title: "Processors", body: "Contracts allowed to carry out private orders. One can only touch a note whose owner named it inside a proof. Taking the executor off this list stops all trading; withdrawals and ragequits go on working." },
            { title: "The publisher", body: "The account that adds checked deposits to the private set. It can add and never remove, and it cannot move funds. If it stops working, new deposits cannot become private, and they can still be taken back by ragequit." },
            { title: "The owner", body: "The account that announces changes here. The role can be given to another address, or taken away, by a change that waits the same six hours." },
            { title: "Closing deposits of an asset", body: "For good. Withdrawals and ragequits go on working." },
            { title: "Naming the OBLUM token for the burn", body: "Once. The lowest price of a lot can be adjusted later." },
          ]}
        />
      </Block>
      <Block title="What nobody can change">
        <Rows
          items={[
            { title: "Your notes", body: "No function moves funds out of a pool without a valid proof made with the note's secrets." },
            { title: "Ragequit", body: "It asks no role and no publisher, and there is no pause." },
            { title: "Fees, the six hours, the 3% price band, the code", body: "All fixed. None of the contracts is upgradeable." },
          ]}
        />
      </Block>
      <div className="pb-[120px] md:pb-[200px]">
        <Suspense fallback={null}>
          <Queue />
        </Suspense>
      </div>
    </>
  );
}

const NAMES: [() => string, string, Abi][] = [[() => CONTRACTS.vault, "Vault", VAULT_ABI as Abi], [() => CONTRACTS.executor, "Executor", EXECUTOR_ABI as Abi], [() => CONTRACTS.feeRouter, "Fee router", FEE_ABI as Abi]];
function describe(target: string, data: string) {
  const hit = NAMES.find(([a]) => a().toLowerCase() === target.toLowerCase());
  if (!hit) return `Call to ${target}`;
  try {
    const d = decodeFunctionData({ abi: hit[2], data: data as `0x${string}` });
    return `${hit[1]}: ${d.functionName}(${JSON.stringify(d.args ?? [], (_, v) => (typeof v === "bigint" ? v.toString() : v)).slice(1, -1)})`;
  } catch {
    return `${hit[1]}: unknown call`;
  }
}

async function Queue() {
  if (!contractsLive())
    return (
      <Block title="Changes waiting">
        <p className="ob-body">None. The contracts are not deployed yet.</p>
      </Block>
    );
  const got = await allEvents().catch(() => null);
  const own = (got?.events ?? []).filter((e) => e.address === CONTRACTS.timelock.toLowerCase());
  const items = own.filter((e) => e.name === "CallScheduled").slice(-30);
  const blocks = await rpcBatch<{ timestamp: string }>(items.map((e) => ({ method: "eth_getBlockByNumber", params: [`0x${e.block.toString(16)}`, false] }))).catch(() => []);
  const now = unixNow();
  const rows = items
    .map((e, i) => {
      const end = own.find((x) => (x.name === "CallExecuted" || x.name === "Cancelled") && x.args.id === e.args.id);
      const from = blocks[i] ? Number(BigInt(blocks[i]!.timestamp)) + Number(e.args.delay) : null;
      return { e, from, state: end ? (end.name === "Cancelled" ? "Cancelled" : "Done") : from && from <= now ? "Can be carried out now" : "Waiting" };
    })
    .reverse();
  return (
    <Block title="Changes announced on the chain">
      {!got ? <p className="ob-warn">The chain could not be reached just now.</p> : rows.length === 0 ? <p className="ob-body">None so far.</p> : null}
      <ul className="ob-list" data-testid="queue">
        {rows.map(({ e, from, state }) => (
          <li key={e.tx + e.log} className="grid gap-1.5 py-5">
            <span className="ob-mono">{describe(String(e.args.target), String(e.args.data))}</span>
            <span className="text-[14px] text-[var(--color-muted)]">
              {state}, not before {utc(from)}.{" "}
              <a className="ob-link" href={explorerTx(e.tx)} target="_blank" rel="noreferrer">
                Announcement
              </a>
            </span>
          </li>
        ))}
      </ul>
      <p className="ob-body mt-4">The wait is {TIMELOCK_HOURS} hours.</p>
    </Block>
  );
}
