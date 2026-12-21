import { encodeAbiParameters, encodeFunctionData, getContractAddress, parseUnits } from "viem";
import { ASSETS, MAX_PRICE_AGE, SWAP_ROUTER, WETH, crossMaxAge } from "@/config/assets";
import { VAULT_ABI } from "@/lib/abi";

/*
 * The fifteen transactions that put OBLUM on a chain, in order, from one account. Used by
 * scripts/deploy-plan.mts, the explorer kit and the end-to-end run, so all of them use the same bytes. Contracts name each other by address, which is known beforehand from the sender's nonce.
 */
export type Roles = { owner: `0x${string}`; publisher: `0x${string}`; insurance: `0x${string}`; treasury: `0x${string}` };
export type Step = { name: string; contract: string | null; address: `0x${string}`; data: `0x${string}`; args: `0x${string}` };
type Hex = `0x${string}`;

const A = { type: "address" } as const;
const FEEDS = { type: "tuple[]", components: [{ name: "token", ...A }, { name: "feed", ...A }, { name: "maxAge", type: "uint32" }, { name: "stock", type: "bool" }, { name: "crossMaxAge", type: "uint32" }, { name: "twapPool", ...A }] } as const;
const ZERO = "0x0000000000000000000000000000000000000000" as const;

export function feedList() {
  return ASSETS.map((a) => ({ token: a.address, feed: a.feed, maxAge: MAX_PRICE_AGE, stock: a.stock, crossMaxAge: crossMaxAge(a), twapPool: a.pool || ZERO }));
}

export function deployPlan(code: Record<string, string>, deployer: Hex, nonce: number, r: Roles): { steps: Step[]; addresses: ReturnType<typeof addressesFrom> } {
  const at = addressesFrom(deployer, nonce);
  const steps: Step[] = [];
  const add = (name: string, contract: string, address: Hex, args: Hex = "0x") => steps.push({ name, contract, address, args, data: (code[contract] + args.slice(2)) as Hex });
  add("OblumTimelock", "OblumTimelock", at.timelock, encodeAbiParameters([A], [r.owner]));
  add("OblumFeeRouter", "OblumFeeRouter", at.feeRouter, encodeAbiParameters([A, A, A], [at.timelock, r.insurance, r.treasury]));
  add("OblumVault", "OblumVault", at.vault, encodeAbiParameters([A, A, A, A], [at.timelock, at.feeRouter, WETH, r.publisher]));
  add("WithdrawalVerifier", "WithdrawalVerifier", at.withdrawalVerifier);
  add("CommitmentVerifier", "CommitmentVerifier", at.commitmentVerifier);
  for (const a of ASSETS) add(`OblumPool ${a.symbol}`, "OblumPool", at.pools[a.symbol], encodeAbiParameters([A, A, A, A], [at.vault, at.withdrawalVerifier, at.commitmentVerifier, a.address]));
  add("OblumExecutor", "OblumExecutor", at.executor, encodeAbiParameters([A, A, A, A, FEEDS], [at.vault, at.feeRouter, at.timelock, SWAP_ROUTER, feedList()]));
  add("OblumOneTimeFactory", "OblumOneTimeFactory", at.factory, encodeAbiParameters([A], [at.vault]));
  const list = ASSETS.map((a) => ({ asset: a.address, pool: at.pools[a.symbol], minDeposit: parseUnits(a.min, a.decimals), maxDeposit: parseUnits(a.max, a.decimals), poolCap: parseUnits(a.cap, a.decimals) }));
  steps.push({ name: "launch", contract: null, address: at.vault, args: "0x", data: encodeFunctionData({ abi: VAULT_ABI, functionName: "launch", args: [list, [at.executor]] }) });
  return { steps, addresses: at };
}

export function addressesFrom(from: Hex, first: number) {
  const at = (k: number) => getContractAddress({ from, nonce: BigInt(first + k) });
  const n = ASSETS.length;
  return {
    timelock: at(0), feeRouter: at(1), vault: at(2), withdrawalVerifier: at(3), commitmentVerifier: at(4),
    pools: Object.fromEntries(ASSETS.map((a, i) => [a.symbol, at(5 + i)])) as Record<string, Hex>,
    executor: at(5 + n), factory: at(6 + n),
  };
}
