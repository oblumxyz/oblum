import { USDG, type Asset } from "@/config/assets";
import { estimateOut, poolPrice8, show } from "@/lib/app/amounts";

/*
 * The minimum a trade may bring. The number on the screen comes from the site's snapshot, which can be up to two minutes old, so it is
 * never sealed into an order: right before the proof is made the pools are read again and the minimum is taken from that.
 */
export type Ask = { a: Asset; b: Asset; amount: bigint; relayFee: bigint; /** Accepted loss in hundredths of a percent, 1 to 300. */ bps: bigint };
export type Quote = { est: bigint; least: bigint };

export function quote(q: Ask, price: (symbol: string) => bigint | null): Quote | null {
  const est = estimateOut(q.a, q.b, q.amount, price, q.relayFee);
  if (est === null || q.bps <= 0n || q.bps > 300n) return null;
  const least = (est * (10_000n - q.bps)) / 10_000n;
  return least > 0n ? { est, least } : null;
}

export const NO_PRICE = "The current Uniswap price could not be read, so nothing was signed or sent. Try again in a moment.";

/** The fresh minimum is below the one the visitor saw. Carries the new numbers for the screen. */
export class LowerQuote extends Error {
  constructor(readonly now: Quote, seen: bigint, b: Asset) {
    super(`The price moved. You would now get at least ${show(now.least, b.decimals, 8)} ${b.symbol} instead of ${show(seen, b.decimals, 8)}. Nothing was signed or sent. If the new number is fine, press Trade again.`);
  }
}

/** Reads each pool of the trade now. A failed read refuses the trade, and a minimum below `seen` needs another click. */
export async function freshQuote(q: Ask, seen: bigint, sqrtPriceOf: (pool: `0x${string}`) => Promise<bigint>): Promise<Quote> {
  const prices = new Map<string, bigint>();
  try {
    await Promise.all([q.a, q.b].map(async (t) => {
      if (t.pool) prices.set(t.symbol, poolPrice8(await sqrtPriceOf(t.pool), BigInt(t.address) < BigInt(USDG), t.decimals));
    }));
  } catch {
    throw new Error(NO_PRICE);
  }
  const now = quote(q, (s) => prices.get(s) ?? null);
  if (!now) throw new Error(NO_PRICE);
  if (now.least < seen) throw new LowerQuote(now, seen, q.b);
  return now;
}
