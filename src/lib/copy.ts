import { contractsLive } from "@/config/contracts";

/* Sentences used in more than one place, so a limit is never worded two ways. */

/** What OBLUM does not do. Shown on /method, /evidence, in llms.txt and in /api/proof. */
export const LIMITS: string[] = [
  "Deposits and withdrawals are public: who paid, how much, when, and where the money went on the way out.",
  "Amounts and times of trades are public. If you move the same unusual amount in and out, or act minutes apart, others can connect the two.",
  "Privacy depends on how many notes share your pool. With few notes it is weak, so the size is shown next to every asset, zero included.",
  "Whoever sends the transaction is visible as its sender. If your own wallet sends the trade, your wallet is linked to it. A relayer or a fresh wallet avoids that; OBLUM does not run a relayer yet.",
  "A new deposit is not private until the publisher adds it to the private set. It can be taken back at any time by its exit address.",
  "The issuer of a stock token can pause, block or destroy tokens, also the ones a pool holds. The same is true for the issuer of USDG.",
  "Your keys are made in this browser and kept only in your backup file. If you lose both, nobody can restore your notes.",
  "Prices come from Chainlink and trades from Uniswap v3. When a stock's price is older than 25 hours, trading it stops until the next one.",
];

export const RELAYER_URL = (process.env.NEXT_PUBLIC_OBLUM_RELAYER_URL ?? "").replace(/\/$/, "");

export const notOpen = () => (contractsLive() ? null : "The contracts are not deployed yet, so nothing can be deposited.");
