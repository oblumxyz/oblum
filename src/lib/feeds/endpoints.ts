/*
 * Read endpoints of Robinhood Chain: the configured RPC (ROBINHOOD_RPC_URL / NEXT_PUBLIC_ROBINHOOD_RPC_URL) first, then the
 * public ones. A local anvil URL is used alone, never mixed with mainnet answers.
 */
const PUBLIC = ["https://rpc.mainnet.chain.robinhood.com", "https://robinhood-rpc.publicnode.com", "https://robinhood.drpc.org"];
const isLocal = (url: string) => /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/.test(url);

export function endpoints(): string[] {
  const own = process.env.ROBINHOOD_RPC_URL || process.env.NEXT_PUBLIC_ROBINHOOD_RPC_URL;
  if (own && isLocal(own)) return [own];
  return [own, ...PUBLIC].filter((u): u is string => Boolean(u)).filter((u, i, all) => all.indexOf(u) === i);
}
