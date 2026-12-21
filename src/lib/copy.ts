import { contractsLive, depositsOpen } from "@/config/contracts";

/* Sentences used in more than one place, so a limit is never worded two ways. */

/** Relayer the app may offer. Empty while nobody runs one, and every sentence about it follows this. */
export const RELAYER_URL = (process.env.NEXT_PUBLIC_OBLUM_RELAYER_URL ?? "").replace(/\/$/, "");
export const RELAYER_LIVE = RELAYER_URL.length > 0;

/** When a stock cannot be traded. Shown on /vault, in the trade form and in LIMITS. */
export const STOCK_HOURS =
  "Stock prices stop for part of every weekend and on market holidays. Once a stock's price is older than 25 hours, the contract refuses trades in it until the next one. Withdrawing and ragequit need no price.";

/** What OBLUM does not do. Shown on /method, /evidence, in llms.txt and in /api/proof. */
export const LIMITS: string[] = [
  ...(contractsLive() && !depositsOpen() ? ["This site takes no deposits until the publisher runs. The contracts have no such switch: a deposit somebody makes by calling them directly waits for that check, and its exit address can take it back at any time."] : []),
  "Deposits and withdrawals are public: who paid, how much, when, and where the money went on the way out.",
  "Amounts and times of trades are public. If you move the same unusual amount in and out, or act minutes apart, others can connect the two.",
  "Privacy depends on how many notes share your pool. With few notes it is weak, so the size is shown next to every asset, zero included.",
  `Whoever sends the transaction is visible as its sender. If your own wallet sends the trade, your wallet is linked to it. A relayer or a fresh wallet avoids that; ${RELAYER_LIVE ? "the app offers one relayer." : "OBLUM does not run a relayer yet."}`,
  "A new deposit is not private until the publisher adds it to the private set. It can be taken back at any time by its exit address.",
  "The issuer of a stock token can pause, block or destroy tokens, also the ones a pool holds. The same is true for the issuer of USDG.",
  "Your keys are made in this browser and kept only in your backup file. If you lose both, nobody can restore your notes.",
  `Prices come from Chainlink and trades go through Uniswap v3. ${STOCK_HOURS}`,
];
