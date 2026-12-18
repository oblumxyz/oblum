import "server-only";
import { decodeFunctionResult, encodeFunctionData, type Abi } from "viem";
import { ASSETS, USDG } from "@/config/assets";
import { BRAND, isAddress } from "@/config/brand";
import { CONTRACTS, contractsLive } from "@/config/contracts";
import { ERC20_ABI, FEED_ABI, FEE_ABI, POOL_ABI, TIMELOCK_ABI, V3_POOL_ABI, VAULT_ABI } from "@/lib/abi";
import { rpcBatch } from "@/lib/feeds/rpc";
import { allEvents, countsOf, shape } from "@/lib/server/events";

/* One snapshot of everything the pages show, read in one go from the chain. Prices exist before the deploy; pool numbers after. */

type Read = { to: string; abi: Abi; fn: string; args?: unknown[] };
async function reads(list: Read[]): Promise<unknown[]> {
  const out: unknown[] = [];
  for (let i = 0; i < list.length; i += 30) {
    const part = list.slice(i, i + 30);
    const raw = await rpcBatch<`0x${string}`>(part.map((r) => ({ method: "eth_call", params: [{ to: r.to, data: encodeFunctionData({ abi: r.abi, functionName: r.fn, args: r.args ?? [] } as never) }, "latest"] })));
    part.forEach((r, k) => {
      try {
        out.push(raw[k] && raw[k]!.length > 2 ? decodeFunctionResult({ abi: r.abi, functionName: r.fn, data: raw[k]! } as never) : null);
      } catch {
        out.push(null);
      }
    });
  }
  return out;
}

export type AssetState = {
  symbol: string;
  /** Chainlink price, 8 decimals, and when it was written. */
  price: string | null;
  priceAt: number | null;
  /** Price of one whole token in USDG from the Uniswap pool, 8 decimals. */
  poolPrice: string | null;
  scope: string | null;
  min: string | null;
  max: string | null;
  cap: string | null;
  held: string | null;
  root: string | null;
  size: number | null;
  closed: boolean | null;
  counts: { deposits: number; fromSwaps: number; inSet: number; waiting: number; ragequits: number; spends: number; payers: number } | null;
  burnLot: string | null;
};
export type State = {
  live: boolean;
  at: number;
  block: number | null;
  assets: AssetState[];
  vault: { publisher: string | null; labels: number | null; labelRoot: string | null; launched: boolean | null; timelock: string | null; deployer: string | null } | null;
  fees: { insurance: string | null; treasury: string | null; token: string | null; burned: string | null } | null;
  delay: number | null;
  token: { supply: string | null } | null;
};

/** 8-decimal USDG price of one whole token from sqrtPriceX96. */
export function poolPrice8(sqrt: bigint, tokenIsZero: boolean, decimals: number): bigint {
  const q = sqrt * sqrt; // price of token0 in token1, 192 fractional bits
  const whole = 10n ** BigInt(decimals);
  const raw = tokenIsZero ? (q * whole) >> 192n : (whole << 192n) / q; // USDG units (6 decimals) with rounding down
  if (raw === 0n) return 0n;
  return (tokenIsZero ? (q * whole * 100n) >> 192n : ((whole * 100n) << 192n) / q);
}

const FRESH_MS = 12_000;
let last: { at: number; value: State } | null = null;
let running: Promise<State> | null = null;

export async function getState(): Promise<State> {
  if (last && Date.now() - last.at < FRESH_MS) return last.value;
  running ??= build().finally(() => (running = null));
  return running;
}

async function build(): Promise<State> {
  const live = contractsLive();
  const s = (v: unknown) => (v === null || v === undefined ? null : String(v));
  const market: Read[] = ASSETS.flatMap((a) => [{ to: a.feed, abi: FEED_ABI as Abi, fn: "latestRoundData" }, ...(a.pool ? [{ to: a.pool, abi: V3_POOL_ABI as Abi, fn: "slot0" }] : [])]);
  const perAsset = (a: (typeof ASSETS)[number]): Read[] => {
    const pool = CONTRACTS.pools[a.symbol];
    const P = POOL_ABI as Abi;
    return [{ to: CONTRACTS.vault, abi: VAULT_ABI as Abi, fn: "assetConfig", args: [a.address] }, { to: a.address, abi: ERC20_ABI as Abi, fn: "balanceOf", args: [pool] }, { to: pool, abi: P, fn: "SCOPE" }, { to: pool, abi: P, fn: "currentRoot" }, { to: pool, abi: P, fn: "currentTreeSize" }, { to: pool, abi: P, fn: "dead" }, { to: CONTRACTS.feeRouter, abi: FEE_ABI as Abi, fn: "burnLot", args: [a.address] }];
  };
  const V = VAULT_ABI as Abi;
  const head: Read[] = live
    ? [
        ...["publisher", "labelCount", "labelRoot", "launched", "TIMELOCK", "DEPLOYER"].map((fn) => ({ to: CONTRACTS.vault, abi: V, fn })),
        ...["INSURANCE", "TREASURY", "token", "totalBurned"].map((fn) => ({ to: CONTRACTS.feeRouter, abi: FEE_ABI as Abi, fn })),
        { to: CONTRACTS.timelock, abi: TIMELOCK_ABI as Abi, fn: "getMinDelay" },
      ]
    : [];
  const own = live ? ASSETS.flatMap(perAsset) : [];
  const [m, h, o, ev] = await Promise.all([reads(market), reads(head), reads(own), allEvents()]);
  if (m.every((x) => x === null)) throw new Error("The chain could not be reached.");
  const counts = live ? countsOf(shape(ev.events, ev.block), ev.events) : {};

  let k = 0;
  const assets = ASSETS.map((a, i): AssetState => {
    const round = m[k++] as readonly [bigint, bigint, bigint, bigint, bigint] | null;
    const slot = a.pool ? (m[k++] as readonly [bigint] | null) : null;
    const w = live ? o.slice(i * 7, i * 7 + 7) : [];
    const cfg = w[0] as readonly [string, bigint, bigint, bigint] | undefined;
    return {
      symbol: a.symbol,
      price: s(round?.[1]),
      priceAt: round ? Number(round[3]) : null,
      poolPrice: slot ? poolPrice8(slot[0], BigInt(a.address) < BigInt(USDG), a.decimals).toString() : null,
      scope: s(w[2]), min: s(cfg?.[1]), max: s(cfg?.[2]), cap: s(cfg?.[3]), held: s(w[1]), root: s(w[3]), size: w[4] == null ? null : Number(w[4]), closed: (w[5] as boolean) ?? null,
      counts: counts[a.symbol] ?? null,
      burnLot: s(w[6]),
    };
  });
  const value: State = {
    live,
    at: Math.floor(Date.now() / 1000),
    block: live ? ev.block : null,
    assets,
    vault: live ? { publisher: s(h[0]), labels: h[1] == null ? null : Number(h[1]), labelRoot: s(h[2]), launched: (h[3] as boolean) ?? null, timelock: s(h[4]), deployer: s(h[5]) } : null,
    fees: live ? { insurance: s(h[6]), treasury: s(h[7]), token: s(h[8]), burned: s(h[9]) } : null,
    delay: live && h[10] != null ? Number(h[10]) : null,
    token: isAddress(BRAND.ca) ? { supply: null } : null,
  };
  last = { at: Date.now(), value };
  return value;
}
