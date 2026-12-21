import Link from "next/link";
import { Suspense } from "react";
import { Block, PageHero, Rows } from "@/components/site/PageHero";
import { ASSETS } from "@/config/assets";
import { TOKEN } from "@/config/brand";
import { contractsLive } from "@/config/contracts";
import { show } from "@/lib/app/amounts";
import { getState } from "@/lib/server/state";
import { pageMeta } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const metadata = pageMeta({ path: "/fees", title: "Fees | OBLUM", description: "0.025% per trade and 0.5% when funds leave. Half buys and burns OBLUM, the rest goes to insurance and the treasury." });

export default function FeesPage() {
  return (
    <>
      <PageHero title={<>Two <em>fees</em></>} lede="0.025% of each trade, and 0.5% of what leaves the vault. They are fixed in the contracts; nobody can raise them.">
        <div className="grid max-w-[520px] grid-cols-2 gap-3">
          {[["Per trade", "0.025%"], ["On the way out", "0.5%"]].map(([k, v]) => (
            <div key={k} className="rounded-2xl border border-[var(--color-line)] bg-[#111]/80 p-5">
              <p className="ob-k">{k}</p>
              <p className="ob-v mt-2">{v}</p>
            </div>
          ))}
        </div>
      </PageHero>
      <Block title="When each one is taken">
        <Rows
          items={[
            { title: "Deposit: nothing", body: "Network gas only." },
            { title: "Trade: 0.025%", body: "Taken from the amount you sell, before the swap. Uniswap's own pool fee comes on top: 0.01% to 0.3% per pool, depending on the asset." },
            { title: "Leaving: 0.5%", body: "Taken from the amount you withdraw. A fee paid to a relayer also leaves the vault, so 0.5% of that fee is taken too." },
            { title: "Ragequit of a deposit: nothing", body: "Taking your own deposit back, in public, is free at any time." },
            { title: "Ragequit of a traded note: 0.5%", body: "A note that came out of a trade pays the same as a normal withdrawal, otherwise ragequit would be the free way out after trading. The fee can never block it: if the token refuses the fee transfer, you receive the whole note." },
          ]}
        />
      </Block>
      <Block title="Where the fees go">
        <Rows
          items={[
            { title: "50% burns OBLUM", body: "Each asset collected for this is put up for sale in lots. Anyone can buy a lot with OBLUM; the price falls with time until somebody takes it, and the OBLUM paid is burned in the same transaction. It starts once the token has been named to the contract through the timelock. Until then this half waits in the fee contract." },
            { title: "25% insurance", body: "Sent to an address kept for losses. It is an address run by the team, not a policy: it holds only what fees bring in, and no payout is promised." },
            { title: "25% treasury", body: "Pays for the work, the publisher and later a relayer." },
          ]}
        />
      </Block>
      <div className="pb-[120px] md:pb-[200px]">
        <Suspense fallback={null}>
          <Collected />
        </Suspense>
      </div>
    </>
  );
}

async function Collected() {
  const s = await getState().catch(() => null);
  return (
    <Block title="Collected so far">
      {!contractsLive() ? (
        <p className="ob-body">Nothing. The contracts are not deployed yet.</p>
      ) : !s ? (
        <p className="ob-warn">The chain could not be reached just now.</p>
      ) : (
        <dl className="ob-lines ob-panel px-5 py-2 md:px-6">
          <div>
            <dt>OBLUM burned</dt>
            <dd>{show(s.fees?.burned, 18)}</dd>
          </div>
          {ASSETS.map((a) => (
            <div key={a.symbol}>
              <dt>{a.symbol} waiting to be sold for OBLUM</dt>
              <dd>{show(s.assets.find((x) => x.symbol === a.symbol)?.burnLot, a.decimals)}</dd>
            </div>
          ))}
        </dl>
      )}
      {TOKEN.isLive ? null : (
        <p className="ob-body mt-4">
          The OBLUM token does not exist yet. See <Link className="ob-link" href="/token">$OBLUM</Link>.
        </p>
      )}
    </Block>
  );
}
