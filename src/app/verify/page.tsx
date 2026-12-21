import { Suspense } from "react";
import { VerifyPanel } from "@/components/verify/VerifyPanel";
import { PageHero } from "@/components/site/PageHero";
import { EVIDENCE_TXS, contractsLive } from "@/config/contracts";
import { allEvents } from "@/lib/server/events";
import { pageMeta } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const metadata = pageMeta({ path: "/verify", title: "Verify | OBLUM", description: "Check an OBLUM proof or transaction without a wallet. The Solidity verifier on Robinhood Chain gives the answer." });

export default function VerifyPage() {
  return (
    <>
      <PageHero title={<>Check it <em>yourself</em></>} lede={contractsLive() ? "No wallet, no account. This site hands the proof to the deployed verifier contract on Robinhood Chain as a read and shows its answer. Nothing is sent or written, and you can ask the contract yourself with the same numbers." : "No wallet, no account. The verifier code on Robinhood Chain decides, and you can ask it yourself with the same numbers."} />
      <div className="ob-wrap pb-[120px] pt-6 md:pb-[200px] md:pt-10">
        <Suspense fallback={<p className="ob-body">Reading the chain…</p>}>
          <Panel />
        </Suspense>
      </div>
    </>
  );
}

async function Panel() {
  const { events } = await allEvents().catch(() => ({ events: [] }));
  const last = events.filter((e) => e.name === "Swapped").at(-1)?.tx ?? EVIDENCE_TXS[0]?.hash ?? null;
  return <VerifyPanel live={contractsLive()} latest={last} />;
}
