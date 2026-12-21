import { Suspense } from "react";
import { Block, PageHero } from "@/components/site/PageHero";
import { ASSETS } from "@/config/assets";
import { explorerAddress } from "@/config/brand";
import { CONTRACTS, closedReason, contractsLive, poolOf } from "@/config/contracts";
import { show } from "@/lib/app/amounts";
import { STOCK_HOURS } from "@/lib/copy";
import { age, usd8, utc } from "@/lib/format";
import { getState, type State } from "@/lib/server/state";
import { pageMeta } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const metadata = pageMeta({ path: "/vault", title: "Vault | OBLUM", description: "What each OBLUM pool holds, how many notes share it, its limits and the prices it uses. Read from Robinhood Chain." });

export default function VaultPage() {
  return (
    <>
      <PageHero title={<>What the vault <em>holds</em></>} lede={contractsLive() ? "One pool per asset. Every number is read from Robinhood Chain when you open this page. " + (closedReason() ?? "") : "One pool per asset. The contracts are not deployed, so every balance and every count is zero. The prices below are already read from the chain."} />
      <Suspense fallback={<p className="ob-wrap ob-body pt-16">Reading the chain…</p>}>
        <Numbers />
      </Suspense>
    </>
  );
}

/** Before the deploy a missing number is zero; after it, a number that could not be read is shown as missing. */
const count = (live: boolean, v: number | undefined) => v ?? (live ? "n/a" : 0);

async function Numbers() {
  const state = await getState().catch(() => null);
  if (!state)
    return (
      <div className="ob-wrap pb-[200px] pt-16">
        <p className="ob-warn">The chain could not be reached just now. Reload in a minute.</p>
      </div>
    );
  return <Tables state={state} />;
}

function Tables({ state }: { state: State }) {
  const live = state.live;
  const rows = ASSETS.map((a) => ({ a, s: state.assets.find((x) => x.symbol === a.symbol)! }));
  const usd = rows.reduce((t, { a, s }) => t + (s.held && s.price ? (BigInt(s.held) * BigInt(s.price)) / 10n ** BigInt(a.decimals) : 0n), 0n);
  return (
    <>
      <section className="ob-wrap pt-10">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" data-reveal>
          {[
            ["Held by all pools, at Chainlink prices", usd8(usd)],
            ["Notes in the private set", live ? String(state.vault?.labels ?? "n/a") : "0"],
            ["OBLUM burned", live ? show(state.fees?.burned, 18) : "0"],
          ].map(([k, v]) => (
            <div key={k} className="ob-panel p-6">
              <p className="ob-k">{k}</p>
              <p className="ob-v mt-3">{v}</p>
            </div>
          ))}
        </div>
      </section>
      <Block title="How many notes share each pool">
        <p className="ob-body max-w-[820px]">A private trade or exit only proves that its note is one of the notes in that pool&apos;s private set. The set size is the most it can hide among; the true number is smaller when only some notes are large enough for the amount, or when one person made several.</p>
        <div className="mt-8 grid grid-cols-1 gap-3 md:grid-cols-2">
          {rows.map(({ a, s }) => {
            const full = s.cap && s.held ? Number((BigInt(s.held) * 1000n) / BigInt(s.cap)) / 10 : 0;
            return (
              <article key={a.symbol} id={a.symbol} className="ob-panel scroll-mt-24 p-6" data-testid={`pool-${a.symbol}`}>
                <div className="flex items-center gap-3">
                  <img src={a.logo} alt="" width={40} height={40} className="rounded-lg" />
                  <h3 className="ob-title min-w-0">
                    {a.name} <span className="text-[var(--color-faint)]">{a.symbol}</span>
                  </h3>
                </div>
                <div className="mt-6 grid grid-cols-2 gap-4">
                  <div>
                    <p className="ob-k">In the private set</p>
                    <p className="ob-v mt-1">{count(live, s.counts?.inSet)}</p>
                  </div>
                  <div className="min-w-0">
                    <p className="ob-k">Held</p>
                    <p className="ob-v mt-1 [overflow-wrap:anywhere]">{live ? show(s.held, a.decimals) : "0"}</p>
                  </div>
                </div>
                <div className="ob-bar mt-5" aria-label={`${full}% of the pool limit`}>
                  <i style={{ width: `${Math.min(100, full)}%` }} />
                </div>
                <dl className="ob-lines mt-4">
                  {([
                    ["Pool limit", `${s.cap ? show(s.cap, a.decimals) : Number(a.cap).toLocaleString("en-US")} ${a.symbol}`],
                    ["One deposit", `${s.min ? show(s.min, a.decimals) : a.min} to ${s.max ? show(s.max, a.decimals) : a.max}`],
                    ["Deposits", count(live, s.counts?.deposits)],
                    ["From how many senders", count(live, s.counts?.payers)],
                    ["Made by trades", count(live, s.counts?.fromSwaps)],
                    ["Waiting for the check", count(live, s.counts?.waiting)],
                    ["Ragequits", count(live, s.counts?.ragequits)],
                  ] as const).map(([k, v]) => (
                    <div key={k}>
                      <dt>{k}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
                  {live ? (
                    <div>
                      <dt>Contract</dt>
                      <dd>
                        <a className="ob-link ob-mono" href={explorerAddress(poolOf(a.symbol))} target="_blank" rel="noreferrer">
                          {poolOf(a.symbol)}
                        </a>
                      </dd>
                    </div>
                  ) : null}
                </dl>
              </article>
            );
          })}
        </div>
      </Block>
      <Block title="The prices it checks trades against">
        <p className="ob-body max-w-[820px]">Chainlink feeds on Robinhood Chain next to the Uniswap pools the trades go through. {STOCK_HOURS}</p>
        <div className="ob-panel mt-8" data-reveal>
          <dl className="ob-lines px-5 py-2 md:px-6" data-testid="prices">
            {rows.map(({ a, s }) => (
              <div key={a.symbol}>
                <dt>{a.name}</dt>
                <dd>
                  {usd8(s.price)} Chainlink, {s.priceAt ? `${age(state.at - s.priceAt)} old` : "no answer"}
                  {a.pool ? <span className="text-[var(--color-muted)]">, {usd8(s.poolPrice)} Uniswap</span> : null}
                </dd>
              </div>
            ))}
          </dl>
        </div>
        <p className="ob-body mt-4">Read {utc(state.at)}.</p>
      </Block>
      <div className="pb-[120px] md:pb-[200px]">
        {live ? (
          <Block title="Who can do what">
            <dl className="ob-lines ob-panel px-5 py-2 md:px-6">
              {([["Publisher, adds deposits to the private set", state.vault?.publisher], ["Timelock, every other change", state.vault?.timelock], ["Insurance, receives a quarter of fees", state.fees?.insurance], ["Treasury, receives a quarter of fees", state.fees?.treasury], ["Vault", CONTRACTS.vault]] as const).map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd className="ob-mono">{v ?? "n/a"}</dd>
                </div>
              ))}
            </dl>
          </Block>
        ) : null}
      </div>
    </>
  );
}
