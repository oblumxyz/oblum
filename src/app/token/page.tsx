import { Block, PageHero, Rows } from "@/components/site/PageHero";
import { CaPill } from "@/components/site/CaPill";
import { ArrowUpRight } from "@/components/site/Icons";
import { BRAND, LAUNCHPAD, TOKEN, buyUrl, chartUrl } from "@/config/brand";
import { pageMeta } from "@/lib/seo";

export const metadata = pageMeta({ path: "/token", title: "$OBLUM | OBLUM", description: "$OBLUM, the OBLUM token. What it does, what is only a concept, and its one address." });

export default function TokenPage() {
  const chart = chartUrl(BRAND.ca);
  return (
    <>
      <PageHero title={<>$OBLUM, the <em>OBLUM token</em></>} lede={TOKEN.isLive ? "This is its only address. Anything else with the name is not ours." : "It does not exist yet. Any token with this name that you can buy today is not ours."}>
        <CaPill testid="token-ca" />
        {TOKEN.isLive ? (
          <div className="mt-5 flex flex-wrap gap-2.5">
            <a className="ob-pill" href={buyUrl()} target="_blank" rel="noreferrer">
              {LAUNCHPAD.name} <ArrowUpRight size={16} />
            </a>
            {chart ? (
              <a className="ob-pill" href={chart} target="_blank" rel="noreferrer">
                Chart <ArrowUpRight size={16} />
              </a>
            ) : null}
          </div>
        ) : null}
      </PageHero>
      <Block title="You do not need it">
        <p className="ob-body max-w-[820px]">Depositing, trading, leaving and verifying work without holding the token. It gives no claim on fees, on the pools or on the treasury, and nothing here promises a price.</p>
      </Block>
      <div className="pb-[120px] md:pb-[200px]">
        <Block title="Token features">
          <Rows
            items={[
              { title: "Burn from fees", body: `In the contracts: half of all fees is sold for $OBLUM, and the $OBLUM paid is burned. ${TOKEN.isLive ? "It has not started: the token still has to be named to the contract through the timelock." : "It begins when the token exists and has been named through the timelock."}` },
              { title: "Fee discount for holders (Concept)", body: "Not built and not in the contracts." },
              { title: "A say in which assets are added (Concept)", body: "Not built." },
            ]}
          />
        </Block>
      </div>
    </>
  );
}
