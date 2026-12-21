import { ASSETS, bySymbol, type Asset } from "@/config/assets";

/* Token amounts as integers; no floating point between what is typed and what is sent. */

export function parseAmount(text: string, decimals: number): bigint | null {
  const t = text.trim().replace(/,/g, "");
  if (!/^\d*(\.\d*)?$/.test(t) || t === "" || t === ".") return null;
  const [w, f = ""] = t.split(".");
  if (f.length > decimals) return null;
  return BigInt(w || "0") * 10n ** BigInt(decimals) + BigInt((f + "0".repeat(decimals)).slice(0, decimals) || "0");
}

/** Full precision, trailing zeros dropped. */
export function exact(v: bigint, decimals: number): string {
  const s = v.toString().padStart(decimals + 1, "0");
  const f = s.slice(-decimals).replace(/0+$/, "");
  return f ? `${s.slice(0, -decimals)}.${f}` : s.slice(0, -decimals);
}
/** For reading: rounded down to `digits` decimals, thousands separated, "<0.0001" rather than a false zero. */
export function show(v: bigint | string | null | undefined, decimals: number, digits = decimals > 8 ? 5 : 2): string {
  if (v === null || v === undefined) return "n/a";
  const n = BigInt(v);
  const cut = n / 10n ** BigInt(Math.max(0, decimals - digits));
  if (cut === 0n && n > 0n) return `<${exact(1n, digits)}`;
  const t = exact(cut, Math.min(digits, decimals));
  const [w, f] = t.split(".");
  return BigInt(w).toLocaleString("en-US") + (f ? `.${f}` : "");
}

export const TRADE_FEE = (amount: bigint) => (amount * 250n + 999_999n) / 1_000_000n;
export const EXIT_FEE = (amount: bigint) => (amount * 50n + 9_999n) / 10_000n;

/** 8-decimal USDG price of one whole token from sqrtPriceX96. */
export function poolPrice8(sqrt: bigint, tokenIsZero: boolean, decimals: number): bigint {
  if (sqrt <= 0n) return 0n;
  const q = sqrt * sqrt; // price of token0 in token1, 192 fractional bits
  const whole = 10n ** BigInt(decimals);
  const raw = tokenIsZero ? (q * whole) >> 192n : (whole << 192n) / q; // USDG units (6 decimals) with rounding down
  if (raw === 0n) return 0n;
  return (tokenIsZero ? (q * whole * 100n) >> 192n : ((whole * 100n) << 192n) / q);
}

/** What a swap should bring at the current Uniswap prices, after OBLUM's fee and the pools' fees. Price impact is not in it. */
export function estimateOut(a: Asset, b: Asset, amount: bigint, price: (s: string) => bigint | null, relayFee = 0n): bigint | null {
  const pa = a.symbol === "USDG" ? 10n ** 8n : price(a.symbol);
  const pb = b.symbol === "USDG" ? 10n ** 8n : price(b.symbol);
  if (!pa || !pb) return null;
  const net = amount - TRADE_FEE(amount) - relayFee - EXIT_FEE(relayFee);
  if (net <= 0n) return null;
  let out = (net * pa * 10n ** BigInt(b.decimals)) / (pb * 10n ** BigInt(a.decimals));
  for (const f of [a.fee, b.fee]) out = (out * BigInt(1_000_000 - f)) / 1_000_000n;
  return out;
}

/** Uniswap v3 path through USDG. */
export function pathOfSwap(a: Asset, b: Asset): `0x${string}` {
  const usdg = bySymbol("USDG")!;
  const fee = (n: number) => n.toString(16).padStart(6, "0");
  const hops = a.symbol === "USDG" ? [a.address, fee(b.fee), b.address] : b.symbol === "USDG" ? [a.address, fee(a.fee), b.address] : [a.address, fee(a.fee), usdg.address, fee(b.fee), b.address];
  return `0x${hops.map((h) => h.replace("0x", "").toLowerCase()).join("")}`;
}
export const others = (s: string) => ASSETS.filter((a) => a.symbol !== s);
