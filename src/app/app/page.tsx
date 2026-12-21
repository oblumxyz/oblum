import { AppShell } from "@/components/app/AppShell";
import { PageHero } from "@/components/site/PageHero";
import { contractsLive, depositsOpen } from "@/config/contracts";
import { pageMeta } from "@/lib/seo";

export const metadata = pageMeta({ path: "/app", title: "App | OBLUM", description: "Make your keys, deposit, trade and leave. Proofs are made in your browser; your keys never reach this server." });

export default function AppPage() {
  return (
    <>
      <PageHero title={<>Your <em>private balance</em></>} lede={depositsOpen() ? "Deposit, trade and leave. Every proof is made in this browser." : contractsLive() ? "The contracts are live and verified. You can make your keys and a backup today; deposits and trades open when the publisher, the program that approves deposits, is running." : "The app is ready and the contracts are not deployed yet. You can make your keys today; deposits open later."} />
      <div className="ob-wrap pb-[120px] pt-6 md:pb-[200px] md:pt-10">
        <AppShell />
        <noscript>
          <p className="ob-warn mt-4">The app needs JavaScript, because your keys and proofs are made in the browser.</p>
        </noscript>
      </div>
    </>
  );
}
