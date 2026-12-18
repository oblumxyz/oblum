import { ASSETS } from "@/config/assets";
import { isAddress } from "@/config/brand";

/*
 * OBLUM's contracts on Robinhood Chain. Not deployed yet (18 Dec 2026). Fill DEPLOYED after the deploy: every page, the API and
 * llms.txt read it. Until the vault address is set, the site says "not deployed yet" and the app cannot send anything.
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
  timelock: "",
  feeRouter: "",
  vault: "",
  withdrawalVerifier: "",
  commitmentVerifier: "",
  executor: "",
  factory: "",
  pools: {},
  deployBlock: 0,
};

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
export const CONTRACTS: Deployment = local() ?? DEPLOYED;

export const contractsLive = () => isAddress(CONTRACTS.vault) && isAddress(CONTRACTS.executor);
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
  return contractsLive()
    ? "The contracts are on Robinhood Chain; their addresses are on the Evidence page."
    : "The contracts are written and tested but not deployed yet, so there is nothing to deposit into today.";
}

/** Team transactions shown on /evidence once they exist: hash + what it proves. */
export const EVIDENCE_TXS: { hash: `0x${string}`; what: string }[] = [];
