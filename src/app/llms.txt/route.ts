import { ASSETS } from "@/config/assets";
import { BRAND, CHAIN, TOKEN, explorerAddress, hasGithub } from "@/config/brand";
import { CONTRACTS, CONTRACT_LIST, contractsLive, depositsOpen, statusSentence } from "@/config/contracts";
import { LIMITS, RELAYER_LIVE } from "@/lib/copy";

export const dynamic = "force-static";

const ADDR = (a: string) => `${a} ${explorerAddress(a)}`;
const PAGES = [["/app", "keys, deposits, trades, withdrawals"], ["/vault", "what each pool holds and how many notes share it"], ["/verify", "check a proof or a transaction without a wallet"], ["/method", "how it works, what is public, how funds can be lost"], ["/fees", "fees and where they go"], ["/timelock", "what can change"], ["/evidence", "addresses, code and file hashes"], ["/roadmap", "built, next, planned"], ["/token", "the token"]];

export function GET() {
  const body = `# ${BRAND.name}

> ${BRAND.slogan}

Status: ${statusSentence()}
Deposits and trades: ${depositsOpen() ? "open" : "closed"}
Relayer: ${RELAYER_LIVE ? "running" : "not running, so the wallet that sends a trade is visible"}
Network: ${CHAIN.name}, chain id ${CHAIN.id}
Token: ${BRAND.symbol}, address ${TOKEN.isLive ? BRAND.ca : "TBA (not launched; any token sold under this name today is not ours)"}

## How it works
A deposit becomes a note that only keys in the visitor's browser can spend. A zero-knowledge proof (circuits and keys of Privacy Pools by 0xbow) lets one shared contract swap that note on Uniswap v3 into a new note. Assets: ${ASSETS.map((a) => a.symbol).join(", ")}.
Fees: 0.025% per trade, 0.5% when funds leave; ragequit of an original deposit is free, ragequit of a traded note pays 0.5%. Half of fees burns ${BRAND.symbol}, a quarter goes to insurance, a quarter to the treasury. Every change waits six hours, and that wait is fixed in the contract. The owner role itself can be changed the same way.

## What it does not do
${LIMITS.map((l) => `- ${l}`).join("\n")}

## Pages
${PAGES.map(([p, d]) => `- [${p}](${BRAND.url}${p}): ${d}`).join("\n")}

## Data
- ${BRAND.url}/api/proof : everything above as JSON
- ${BRAND.url}/api/state : balances, limits, set sizes and prices
- ${BRAND.url}/api/events : every public note event
${contractsLive() ? `\n## Contracts\n${CONTRACT_LIST.map((c) => `- ${c.name}: ${ADDR(CONTRACTS[c.key])}`).join("\n")}\n${ASSETS.map((a) => `- OblumPool, ${a.symbol}: ${ADDR(CONTRACTS.pools[a.symbol])}`).join("\n")}\n` : ""}${hasGithub ? `\nSource: ${BRAND.github}\n` : ""}`;
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8" } });
}
