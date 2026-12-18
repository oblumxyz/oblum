import { decodeErrorResult, type Abi } from "viem";
import { EXECUTOR_ABI, POOL_ABI, VAULT_ABI } from "@/lib/abi";
import { ERROR_WORDS } from "@/lib/client";
import { RpcError, rpc } from "@/lib/feeds/rpc";

const ERRORS = [...VAULT_ABI, ...POOL_ABI, ...EXECUTOR_ABI].filter((x) => x.type === "error").filter((x, i, all) => all.findIndex((y) => y.name === x.name) === i) as Abi;

/** Runs a call against the chain. Returns null when it would succeed, else the contract's reason in plain words. */
export async function ethCallFrom(from: string, to: string, data: string): Promise<string | null> {
  for (let tries = 1; ; tries++) try {
    await rpc("eth_call", [{ from, to, data }, "latest"]);
    return null;
  } catch (e) {
    if (!(e instanceof RpcError) || !e.revert) {
      // Only a read, so asking again is harmless. The log says that it happened, never what was asked.
      console.log(`no answer from the RPC (try ${tries} of 3)`);
      if (tries === 3) return "The chain could not be reached.";
      await new Promise((r) => setTimeout(r, 700 * tries));
      continue;
    }
    try {
      const name = decodeErrorResult({ abi: ERRORS, data: e.data as `0x${string}` }).errorName;
      return ERROR_WORDS[name] ?? name;
    } catch {
      return "The chain refused the order.";
    }
  }
}
