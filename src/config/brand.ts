// Single place to change project identity. Everything on the site reads from here.
// To publish the real token contract address, replace the value of CA below. The footer pill, the token page and every
// explorer link derive from it. Anything that is not a 0x + 40 hex address is treated as "not launched yet".

/** Contract address of $OBLUM on Robinhood Chain. "TBA" until the token exists. */
const CA: string = "0x999c4bb316AE48174733cB0c58869Edb467FAcA3";

/** True once the domain serves this site. While false, pages carry noindex. Live since 19 Dec 2026. */
export const DOMAIN_LIVE = true;

export const isAddress = (v: string): v is `0x${string}` => /^0x[0-9a-fA-F]{40}$/.test(v);

const NAME = "OBLUM";
/** Shown upper case everywhere. The only place the ticker is written. */
const TICKER = "OBLUM";
const DOMAIN = "oblum.xyz";
/** X account of the project. Empty hides X links, twitter:site and sameAs. */
const X_HANDLE: string = "oblumxyz";

export const BRAND = {
  name: NAME,
  short: NAME,
  slug: "oblum",
  ticker: TICKER,
  symbol: `$${TICKER}`,
  domain: DOMAIN,
  url: `https://${DOMAIN}`,
  tokenName: NAME,
  slogan:
    "Trade stock tokens on Robinhood Chain from a private balance. OBLUM keeps your funds as notes only your keys can spend, and trades them through one shared account. Uniswap sees that account; the wallet that sends the transaction stays public.",
  tagline: "Stock tokens on Robinhood Chain, held as notes only your keys can spend and traded through one shared account.",
  category: "Private balance for stock tokens",
  chainName: "Robinhood Chain",
  description: `${NAME} turns USDG, WETH and five official stock tokens on Robinhood Chain into notes only your keys can spend, and swaps them through one shared contract. Deposits, withdrawals, amounts and times stay public.`,
  x: X_HANDLE ? `https://x.com/${X_HANDLE}` : "",
  hasX: X_HANDLE.length > 0,
  xHandle: X_HANDLE ? `@${X_HANDLE}` : "",
  /** Public source repository. Empty hides the footer link, sameAs and the llms.txt source line. */
  github: "https://github.com/oblumxyz/oblum" as string,
  ca: CA,
} as const;

/** True once BRAND.github points at an actual repository (owner/name), not empty or the bare host. */
export const hasGithub = /^https:\/\/github\.com\/[^/]+\/[^/]+/.test(BRAND.github);

// Public endpoints are the default. An operator can point the site at a private RPC with ROBINHOOD_RPC_URL
// (server) / NEXT_PUBLIC_ROBINHOOD_RPC_URL (browser). Both are optional.
const PUBLIC_RPC = "https://rpc.mainnet.chain.robinhood.com";

export const CHAIN = {
  id: 4663,
  hex: "0x1237",
  name: "Robinhood Chain",
  nativeSymbol: "ETH",
  decimals: 18,
  publicRpc: PUBLIC_RPC,
  rpc: process.env.NEXT_PUBLIC_ROBINHOOD_RPC_URL || PUBLIC_RPC,
  /** Second public endpoint, used for reads only when the first one fails. */
  fallbackRpc: "https://robinhood-rpc.publicnode.com",
  /** Third read endpoint for server code (some networks intercept the official host). */
  spareRpc: "https://robinhood.drpc.org",
  explorer: "https://robinhoodchain.blockscout.com",
} as const;

/** wallet_addEthereumChain parameters, used when the wallet does not know the chain yet (error 4902). */
export function addChainParams() {
  return {
    chainId: CHAIN.hex,
    chainName: CHAIN.name,
    rpcUrls: [CHAIN.publicRpc],
    blockExplorerUrls: [CHAIN.explorer],
    nativeCurrency: { name: "Ether", symbol: CHAIN.nativeSymbol, decimals: CHAIN.decimals },
  };
}

/** RPC for server code: the private endpoint when set, else the public one. */
export function serverRpc() {
  return process.env.ROBINHOOD_RPC_URL || process.env.NEXT_PUBLIC_ROBINHOOD_RPC_URL || PUBLIC_RPC;
}

export const TOKEN = {
  get isLive() {
    return isAddress(BRAND.ca);
  },
  get explorerUrl() {
    return isAddress(BRAND.ca) ? explorerToken(BRAND.ca) : null;
  },
};

export function explorerAddress(address: string) {
  return `${CHAIN.explorer}/address/${address}`;
}
export function explorerToken(address: string) {
  return `${CHAIN.explorer}/token/${address}`;
}
export function explorerTx(hash: string) {
  return `${CHAIN.explorer}/tx/${hash}`;
}
export function shortAddress(address: string, head = 6, tail = 4) {
  if (address.length <= head + tail + 2) return address;
  return `${address.slice(0, head)}…${address.slice(-tail)}`;
}

/**
 * Chart links: DEXTools only. Robinhood Chain is listed there under the chain slug "robinhood".
 */
export const DEXTOOLS_CHAIN = "robinhood";
export function chartUrl(address: string): string | null {
  return isAddress(address) ? `https://www.dextools.io/app/en/${DEXTOOLS_CHAIN}/pair-explorer/${address.toLowerCase()}` : null;
}

/**
 * The launchpad is TBA in public copy until the token exists; before that the buy button says "At launch". OBLUM itself never
 * needs the token.
 */
export const LAUNCHPAD = {
  name: "Pons",
  home: "https://ponsfamily.com/launchpad",
  tokenUrl: (address: string) => `https://ponsfamily.com/launchpad/${address.toLowerCase()}`,
} as const;

export function buyUrl(): string {
  return isAddress(BRAND.ca) ? LAUNCHPAD.tokenUrl(BRAND.ca) : LAUNCHPAD.home;
}
