/*
 * What OBLUM can hold. Addresses, pools and feeds were read from Robinhood Chain on 18 Dec 2026 (referensi/chain/facts-1812.txt,
 * depth-1812.txt). The stock tokens are Robinhood's own (made by its factory behind its beacon), never picked by ticker.
 * NVDA is the example of the plan; META, CRCL, AMZN and SPCX had the deepest in-range Uniswap v3 pools that day.
 */
export type Asset = {
  symbol: string;
  name: string;
  address: `0x${string}`;
  decimals: number;
  stock: boolean;
  feed: `0x${string}`;
  /** Uniswap v3 fee tier of the pool against USDG that swaps use; 0 for USDG itself. */
  fee: number;
  /** That pool; its ten-minute average must agree with the feed before two orders are crossed. */
  pool: `0x${string}` | "";
  logo: string;
  /** Launch limits, in whole units as decimal strings (about 1 / 500 / 25,000 dollars on 18 Dec 2026). */
  min: string;
  max: string;
  cap: string;
};

export const USDG = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168" as const;
export const WETH = "0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73" as const;
export const SWAP_ROUTER = "0xCaf681a66D020601342297493863E78C959E5cb2" as const;
/** 24 h heartbeat of every feed below, plus one hour. */
export const MAX_PRICE_AGE = 90_000;

/** Crossing uses the feed price itself, so it wants a younger one. The dollar feed only moves daily. */
export const crossMaxAge = (a: Asset) => (a.symbol === "USDG" ? 90_000 : 3_600);

export const ASSETS: Asset[] = [
  { symbol: "USDG", name: "Global Dollar", address: USDG, decimals: 6, stock: false, feed: "0x61B7e5650328764B076A108EFF5fa7282a1B9aD2", fee: 0, pool: "", logo: "/tokens/usdg.webp", min: "1", max: "500", cap: "25000" },
  { symbol: "WETH", name: "Wrapped Ether", address: WETH, decimals: 18, stock: false, feed: "0x78F3556b67E17Df817D51Ef5a990cDaF09E8d3A9", fee: 100, pool: "0x52e65B17fB6E5BA00Ed806f37Afcd2DaA50271Ca", logo: "/tokens/eth.webp", min: "0.0007", max: "0.35", cap: "17.5" },
  { symbol: "NVDA", name: "NVIDIA", address: "0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC", decimals: 18, stock: true, feed: "0x379EC4f7C378F34a1B47E4F3cbeBCbAC3E8E9F15", fee: 500, pool: "0xd4EB21209C4D6093f80B5b84f5C45cc093EA14a3", logo: "/stocks/nvda.webp", min: "0.0075", max: "3.7", cap: "185" },
  { symbol: "META", name: "Meta Platforms", address: "0xc0D6457C16Cc70d6790Dd43521C899C87ce02f35", decimals: 18, stock: true, feed: "0x7C38C00C30BEe9378381E7B6135d7283356D71b1", fee: 500, pool: "0xBFEB2e8aDC8AD18878cB4c625e24030B9671E44D", logo: "/stocks/meta.webp", min: "0.0015", max: "0.7", cap: "35" },
  { symbol: "CRCL", name: "Circle", address: "0xdF0992E440dD0be65BD8439b609d6D4366bf1CB5", decimals: 18, stock: true, feed: "0x6652eDf64bA3731C4F2D3ce821A0Fb1f1f6b482a", fee: 3000, pool: "0x654E4143e82a5824445Ade0824351C2A9ACD95a8", logo: "/stocks/crcl.webp", min: "0.025", max: "11.5", cap: "575" },
  { symbol: "AMZN", name: "Amazon", address: "0x12f190a9F9d7D37a250758b26824B97CE941bF54", decimals: 18, stock: true, feed: "0xD5a1508ceD74c084eBf3cBe853e2C968fB2a651C", fee: 3000, pool: "0x8AC92DA74AB5F3b1d024Dc1943Ad7e15Dc4179Ef", logo: "/stocks/amzn.webp", min: "0.004", max: "1.9", cap: "95" },
  { symbol: "SPCX", name: "SpaceX", address: "0x4a0E65A3EcceC6dBe60AE065F2e7bb85Fae35eEa", decimals: 18, stock: true, feed: "0xB265810950ba6c5C0Ff821c9963014a56fD8Bffb", fee: 500, pool: "0xc61284332117c3FB23A2A56cceFFD07F7aF60029", logo: "/stocks/spcx.webp", min: "0.007", max: "3.3", cap: "165" },
];

export const bySymbol = (s: string) => ASSETS.find((a) => a.symbol === s.toUpperCase());
export const byAddress = (a: string) => ASSETS.find((x) => x.address.toLowerCase() === a.toLowerCase());
