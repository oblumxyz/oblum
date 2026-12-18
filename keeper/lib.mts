import { readFileSync } from "node:fs";
import { createWalletClient, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { addChainParams, CHAIN } from "@/config/brand";
import { endpoints } from "@/lib/feeds/endpoints";
import { rpc } from "@/lib/feeds/rpc";
import { buildTxFees } from "@/lib/txfees";

/** Reads a key from the file named in an environment variable. The key itself is never an argument, a variable or a log line. */
export function accountFrom(variable: string) {
  const path = process.env[variable];
  if (!path) return null;
  const key = readFileSync(path, "utf8").trim();
  if (!/^0x[0-9a-fA-F]{64}$/.test(key)) throw new Error(`The file named in ${variable} does not hold a private key (0x and 64 hex characters).`);
  return privateKeyToAccount(key as Hex);
}

const chain = { id: CHAIN.id, name: CHAIN.name, nativeCurrency: addChainParams().nativeCurrency, rpcUrls: { default: { http: [CHAIN.publicRpc] } } };

/** One sender per process: transactions leave one after the other, each with its own nonce. */
export function sender(account: NonNullable<ReturnType<typeof accountFrom>>) {
  const w = createWalletClient({ account, chain, transport: http(endpoints()[0]) });
  let line: Promise<unknown> = Promise.resolve();
  return (to: Hex, data: Hex): Promise<Hex> => {
    const job = line.then(async () => {
      const gas = await rpc<string>("eth_estimateGas", [{ from: account.address, to, data }]);
      const block = await rpc<{ baseFeePerGas: string }>("eth_getBlockByNumber", ["latest", false]);
      const f = buildTxFees(gas, block.baseFeePerGas);
      const nonce = Number(BigInt(await rpc<string>("eth_getTransactionCount", [account.address, "pending"])));
      const raw = await w.signTransaction({ to, data, nonce, gas: BigInt(f.gas), maxFeePerGas: BigInt(f.maxFeePerGas), maxPriorityFeePerGas: BigInt(f.maxPriorityFeePerGas), type: "eip1559" } as never);
      return rpc<Hex>("eth_sendRawTransaction", [raw]);
    });
    line = job.catch(() => undefined);
    return job;
  };
}

export async function receipt(hash: string, tries = 60): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    const r = await rpc<{ status: string } | null>("eth_getTransactionReceipt", [hash]).catch(() => null);
    if (r) return r.status === "0x1";
    await new Promise((x) => setTimeout(x, 1_000));
  }
  return false;
}
