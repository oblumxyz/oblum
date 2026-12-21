import { Block, PageHero, Rows } from "@/components/site/PageHero";
import { EVIDENCE_TXS, contractsLive, depositsOpen } from "@/config/contracts";
import { RELAYER_LIVE } from "@/lib/copy";
import { pageMeta } from "@/lib/seo";

export const metadata = pageMeta({ path: "/roadmap", title: "Roadmap | OBLUM", description: "What OBLUM has built, what comes next, and what is only planned." });

export default function RoadmapPage() {
  return (
    <>
      <PageHero title={<>Built, next, <em>planned</em></>} lede="No dates. A thing moves up this page when it works." />
      <Block title="Built">
        <Rows
          items={[
            { title: "Contracts", body: `Seven pools, the vault, the shared account with matching, one-time addresses, fees with the burn sale, and the six-hour timelock. ${contractsLive() ? "Live on Robinhood Chain since 21 December 2026, source verified." : "Written and tested, not deployed."}` },
            { title: "The app", body: "Keys, backup, deposits, trades, withdrawals, ragequit, recovery from the chain, a basic viewing file. Proofs run in the browser." },
            { title: "Verify", body: contractsLive() ? "Any proof can be checked by the verifier contracts on Robinhood Chain, without a wallet." : "Check any proof against the verifier code without a wallet." },
          ]}
        />
      </Block>
      <Block title="Next">
        <Rows
          items={[
            ...(contractsLive() ? [] : [{ title: "Deployment", body: "With the launch limits shown on the Vault page, then the first real transactions by the team, listed under Evidence." }]),
            ...(depositsOpen() ? [] : [{ title: "A running publisher", body: "The program that checks and approves deposits is written and tested. It is not running yet, and deposits and trades stay closed until it does." }]),
            ...(contractsLive() && EVIDENCE_TXS.length === 0 ? [{ title: "The first real transactions", body: "A deposit, a private trade and a withdrawal by the team, listed under Evidence." }] : []),
            ...(RELAYER_LIVE ? [] : [{ title: "A running relayer", body: "The program is written: it sends orders so that no wallet of yours appears, and looks for opposite orders. Nobody runs it yet, so the app does not offer it." }]),
          ]}
        />
      </Block>
      <div className="pb-[120px] md:pb-[200px]">
        <Block title="Planned">
          <Rows
            items={[
              { title: "More stock tokens", body: "Where the Uniswap pool is deep enough and a Chainlink feed exists." },
              { title: "A second operator for the private set", body: "So that adding deposits does not depend on one account." },
              { title: "A fee discount for OBLUM holders", body: "Not designed in detail, and not in the contracts. The fees there are fixed, so this would need a new executor contract, added in public through the timelock." },
              { title: "A fuller viewing key", body: "One that follows future notes as well. Today's file is a snapshot." },
            ]}
          />
        </Block>
      </div>
    </>
  );
}
