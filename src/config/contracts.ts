import { ASSETS } from "@/config/assets";
import { isAddress } from "@/config/brand";

/*
 * OBLUM's contracts on Robinhood Chain. Deployed on 21 Dec 2026 and verified on Blockscout. Every page, the API, llms.txt and
 * `npm run verify-deployment` read DEPLOYED. With an empty vault address the site says "not deployed yet" and the app sends nothing.
 */
type Addr = `0x${string}` | "";
export type Deployment = {
  timelock: Addr;
  feeRouter: Addr;
  vault: Addr;
  withdrawalVerifier: Addr;
  commitmentVerifier: Addr;
  executor: Addr;
  factory: Addr;
  /** One pool per asset, keyed by symbol. */
  pools: Record<string, Addr>;
  /** Block of the first deploy transaction; event scans start here. */
  deployBlock: number;
};

export const DEPLOYED: Deployment = {
  timelock: "0xD563C10114847E82eF37597990b4e2178f1cB9b4",
  feeRouter: "0xaE89BBCC1Ad9aD6047F3c033fF8783a32974Bd63",
  vault: "0x663B94Ea661244eB05652D1446e08B1C91325fBA",
  withdrawalVerifier: "0x03f0BdD1C376a21a6Fc9891CA7DADDB93a5d495f",
  commitmentVerifier: "0xd9DD33305B6741F6d38388200ABb123F3c39e296",
  executor: "0xbEC3d6D3FE1eaA9Ef72D42aa07AF795Abba2b47a",
  factory: "0x817d37C47607a9C8e5b3d8c55f7b630c68b5B240",
  pools: {
    USDG: "0x0719957829Ea77730331Deb9d36b05C1FA4c5BaE",
    WETH: "0xB8155C4b6590446A462396cD0c14d156b4295760",
    NVDA: "0x7e237182F69b1675243EC8553b54507843d831a1",
    META: "0xc13d19f8AA4358017CE14fA0Ee7B07D096965D6C",
    CRCL: "0x229B1FD6086520507713a8E95b77B33f0f18f759",
    AMZN: "0x5D07a708EC2f4A6C25AD13FA800aE5BeE80a6ffe",
    SPCX: "0xdE6C72C22A4500BA7744e7B1eDfFd7094b351318",
  },
  deployBlock: 143299556,
};

/**
 * Set to true when the publisher program (keeper/associate.mts --send) runs. Until then nobody approves deposits, so the site takes
 * none in and offers no trades. Withdrawing, ragequit and rescuing a one-time address never look at this.
 */
export const PUBLISHER_LIVE: boolean = false;

/** Local end-to-end runs (anvil, RPC on 127.0.0.1) may point the site at their own deployment. Ignored on any other RPC. */
const LOCAL_RPC = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(process.env.NEXT_PUBLIC_ROBINHOOD_RPC_URL ?? "");
function local(): Deployment | null {
  if (!LOCAL_RPC) return null;
  try {
    return JSON.parse(process.env.NEXT_PUBLIC_OBLUM_LOCAL ?? "") as Deployment;
  } catch {
    return null;
  }
}
const LOCAL_RUN = local();
export const CONTRACTS: Deployment = LOCAL_RUN ?? DEPLOYED;

export const contractsLive = () => isAddress(CONTRACTS.vault) && isAddress(CONTRACTS.executor);
/** Deposits and trades. A local end-to-end run brings its own publisher. */
export const depositsOpen = () => contractsLive() && (PUBLISHER_LIVE || LOCAL_RUN !== null);
export const NO_CONTRACTS = "The contracts are not deployed yet, so nothing can be deposited.";
export const NO_PUBLISHER = "The contracts are live and verified. Deposits and trades open when the publisher, the program that approves deposits, is running.";
/** Why nothing can be deposited or traded right now, or null. */
export const closedReason = (): string | null => (!contractsLive() ? NO_CONTRACTS : depositsOpen() ? null : NO_PUBLISHER);
/** Called first inside every action that brings funds in or trades them, so a button alone is not the lock. */
export function assertOpen() {
  const why = closedReason();
  if (why) throw new Error(why);
}
export const poolOf = (symbol: string): Addr => CONTRACTS.pools[symbol] ?? "";

/** Canonical Poseidon libraries the contracts are linked to; already on Robinhood Chain. */
export const POSEIDON = {
  T3: "0x3333333C0A88F9BE4fd23ed0536F9B6c427e3B93",
  T4: "0x4443338EF595F44e0121df4C21102677B142ECF0",
} as const;

export const FEES = { tradeBps: 2.5, exitBps: 50, burnPct: 50, insurancePct: 25, treasuryPct: 25 } as const;
export const TIMELOCK_HOURS = 6;

export const CONTRACT_LIST: { key: Exclude<keyof Deployment, "pools" | "deployBlock">; name: string; what: string }[] = [
  { key: "vault", name: "OblumVault", what: "The way in and out, and the list of deposits a private proof can point to." },
  { key: "executor", name: "OblumExecutor", what: "The one shared account that trades for everyone. It keeps no balance." },
  { key: "factory", name: "OblumOneTimeFactory", what: "Gives each note its own deposit address." },
  { key: "feeRouter", name: "OblumFeeRouter", what: "Splits the fees and sells the burn half for OBLUM." },
  { key: "timelock", name: "OblumTimelock", what: "Every change waits here for six hours." },
  { key: "withdrawalVerifier", name: "WithdrawalVerifier", what: "Checks a private proof. Published code of Privacy Pools." },
  { key: "commitmentVerifier", name: "CommitmentVerifier", what: "Checks a ragequit proof. Published code of Privacy Pools." },
];
export const POOL_COUNT = ASSETS.length;

export function statusSentence(): string {
  if (contractsLive()) return depositsOpen() ? "The contracts are live and verified on Robinhood Chain." : NO_PUBLISHER;
  return "The contracts are written and tested but not deployed yet, so there is nothing to deposit into today.";
}

/** Team transactions shown on /evidence once they exist: hash + what it proves. */
export const EVIDENCE_TXS: { hash: `0x${string}`; what: string }[] = [];
