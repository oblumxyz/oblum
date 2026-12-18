import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { DeployPanel } from "@/components/deploy/DeployPanel";
import { CHAIN } from "@/config/brand";
import sums from "@/lib/contracts/sums.json";

export const dynamic = "force-dynamic";
export const metadata = { title: "Deploy OBLUM (local)", robots: { index: false, follow: false } };

// Owner tool, local only: on any public host this route is a 404.
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

export default async function DeployPage() {
  const host = (await headers()).get("host") ?? "";
  if (!LOCAL_HOST.test(host)) notFound();
  return (
    <div className="ob-wrap pb-24 pt-[120px]">
      <h1 className="ob-h2">Deploy OBLUM</h1>
      <p className="ob-body mt-4 max-w-[820px]">Local owner tool. Sends fifteen transactions to {CHAIN.name} from your own wallet, in order. The owner, insurance and treasury addresses are fixed for good; the publisher can later be changed through the timelock.</p>
      <dl className="ob-lines ob-panel mt-8 px-5 py-2">
        {Object.entries(sums).map(([n, s]) => (
          <div key={n}>
            <dt>{n}, sha256 of the creation code</dt>
            <dd className="ob-mono" data-testid={`sum-${n}`}>{s}</dd>
          </div>
        ))}
      </dl>
      <DeployPanel />
    </div>
  );
}
