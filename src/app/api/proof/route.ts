import { ASSETS } from "@/config/assets";
import { BRAND, CHAIN } from "@/config/brand";
import { CONTRACTS, EVIDENCE_TXS, FEES, POSEIDON, TIMELOCK_HOURS, closedReason, contractsLive, depositsOpen } from "@/config/contracts";
import { LIMITS, RELAYER_LIVE } from "@/lib/copy";
import sums from "@/lib/contracts/sums.json";
import { allowPublic, tooMany } from "@/lib/guard";
import { publicError } from "@/lib/server/public-error";
import { ok } from "@/lib/server/respond";
import { getState } from "@/lib/server/state";
import { getStore } from "@/lib/server/store";
import { ZK_FILES } from "@/lib/zk/prove";

export const dynamic = "force-dynamic";
export const maxDuration = 45;

/* GET /api/proof: everything the site claims, with the address or number that backs it. Nothing here is typed in by hand. */
export async function GET(request: Request) {
  if (!(await allowPublic(getStore(), request, "proof", 20, 400))) return tooMany();
  const state = await getState().catch((e) => ({ error: publicError("state", e) }));
  return ok(
    {
      project: BRAND.name,
      what: BRAND.description,
      chain: { name: CHAIN.name, id: CHAIN.id },
      contracts: { deployed: contractsLive(), addresses: contractsLive() ? CONTRACTS : null, creationCodeSha256: sums, poseidonLibraries: POSEIDON },
      depositsOpen: depositsOpen(),
      closedReason: closedReason(),
      relayerOffered: RELAYER_LIVE,
      assets: ASSETS.map((a) => ({ symbol: a.symbol, token: a.address, feed: a.feed, uniswapPool: a.pool || null })),
      circuits: ZK_FILES,
      fees: { tradePercent: FEES.tradeBps / 100, exitPercent: FEES.exitBps / 100, split: { burn: FEES.burnPct, insurance: FEES.insurancePct, treasury: FEES.treasuryPct } },
      timelockHours: TIMELOCK_HOURS,
      timelockDelayFixed: true,
      state,
      evidenceTxs: EVIDENCE_TXS,
      limits: LIMITS,
    },
    15,
  );
}
