/*
 * A throwaway copy of Robinhood Chain for end-to-end runs: addresses, funding and a fake browser wallet. Everything talks to the
 * local anvil only.
 */
import { randomBytes } from "node:crypto";
import { encodeFunctionData, parseAbi, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAddress } from "viem/accounts";

export const RPC = process.env.E2E_RPC ?? "http://127.0.0.1:7321";
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(RPC)) throw new Error("The end-to-end run only talks to a chain on 127.0.0.1.");

export async function chain<T = unknown>(method: string, params: unknown[] = []): Promise<T> {
  const r = (await (await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json()) as { result: T; error?: { message: string; data?: string; code: number } };
  if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code, data: r.error.data });
  return r.result;
}
/** Receipt of a transaction; the node mines at once, but not always before it answers. */
export async function mined(hash: string) {
  for (;;) {
    const r = await chain<{ status: string; gasUsed: string } | null>("eth_getTransactionReceipt", [hash]);
    if (r) return r;
    await new Promise((x) => setTimeout(x, 30));
  }
}
export const anyAddress = (): Hex => `0x${randomBytes(20).toString("hex")}`;
export const newKey = () => {
  const key = generatePrivateKey();
  return { key, address: privateKeyToAddress(key) };
};
export async function actAs(address: Hex, eth = 10n) {
  await chain("anvil_impersonateAccount", [address]);
  await chain("anvil_setBalance", [address, `0x${(eth * 10n ** 18n).toString(16)}`]);
}
export async function sendAs(from: Hex, to: Hex, data: Hex, value = 0n) {
  const hash = await chain<Hex>("eth_sendTransaction", [{ from, to, data, value: `0x${value.toString(16)}`, gas: "0x5b8d80" }]);
  const r = await mined(hash);
  if (r.status !== "0x1") throw new Error(`failed: ${hash}`);
  return { hash, gas: Number(BigInt(r.gasUsed)) };
}
const ERC20 = parseAbi(["function transfer(address,uint256) returns (bool)", "function approve(address,uint256) returns (bool)", "function balanceOf(address) view returns (uint256)"]);
export const transfer = (token: Hex, from: Hex, to: Hex, amount: bigint) => sendAs(from, token, encodeFunctionData({ abi: ERC20, functionName: "transfer", args: [to, amount] }));
export const approve = (token: Hex, from: Hex, to: Hex, amount: bigint) => sendAs(from, token, encodeFunctionData({ abi: ERC20, functionName: "approve", args: [to, amount] }));
export const balance = async (token: Hex, who: Hex) => BigInt(await chain<Hex>("eth_call", [{ to: token, data: encodeFunctionData({ abi: ERC20, functionName: "balanceOf", args: [who] }) }, "latest"]));

/** Script that announces two EIP-6963 wallets: one that works (through window.__wallet) and Phantom, which cannot add the chain. */
export function walletScript(address: string, chainId = "0x1237") {
  return `(() => {
    let chain = "${chainId}"; const on = {};
    const provider = {
      request: async ({ method, params }) => {
        if (method === "eth_requestAccounts" || method === "eth_accounts") return ["${address}"];
        if (method === "eth_chainId") return chain;
        if (method === "wallet_switchEthereumChain") {
          if (!window.__added && chain !== "0x1237") { const e = new Error("unknown chain"); e.code = 4902; throw e; }
          chain = params[0].chainId; (on.chainChanged || []).forEach((f) => f(chain)); return null;
        }
        if (method === "wallet_addEthereumChain") { window.__added = params[0]; chain = params[0].chainId; (on.chainChanged || []).forEach((f) => f(chain)); return null; }
        const r = JSON.parse(await window.__wallet(JSON.stringify({ method, params })));
        if (r.error) { const e = new Error(r.error.message); e.code = r.error.code; throw e; }
        return r.result;
      },
      on: (n, f) => { (on[n] ||= []).push(f); }, removeListener: () => {},
    };
    const icon = "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>";
    const say = (name, rdns) => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info: { uuid: rdns, name, icon, rdns }, provider }) }));
    const both = () => { say("MetaMask", "io.metamask"); say("Phantom", "app.phantom"); };
    window.addEventListener("eip6963:requestProvider", both); both();
  })()`;
}
