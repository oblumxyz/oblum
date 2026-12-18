import { concatHex, encodeAbiParameters, getCreate2Address, type Abi } from "viem";
import { ERC20_ABI } from "@/lib/abi";
import { read, rpcCall } from "@/lib/client";
import code from "@/lib/contracts/onetime.json";

type Hex = `0x${string}`;
const A = { type: "address" } as const;

/**
 * A one-time address, computed here. Asking the factory would hand the relay the note's lock and exit address before the visitor
 * ever used them.
 */
export function oneTimeAddress(factory: Hex, vault: Hex, asset: Hex, precommitment: bigint, exit: Hex): Hex {
  const args = encodeAbiParameters([A, A, { type: "uint256" }, A], [vault, asset, precommitment, exit]);
  return getCreate2Address({ from: factory, salt: `0x${"0".repeat(64)}`, bytecode: concatHex([code.creation as Hex, args]) });
}

/** The computed address is right only if the factory deploys this very code. Its code is public, and everyone's check is the same. */
export async function factoryMatches(factory: string): Promise<boolean> {
  const runtime = await rpcCall<string>("eth_getCode", [factory, "latest"]);
  return runtime.toLowerCase().includes(code.creation.slice(2).toLowerCase());
}

/** Balance of one address, alone in its request. */
export const heldBy = (asset: string, address: string) => read<bigint>({ to: asset, abi: ERC20_ABI as Abi, fn: "balanceOf", args: [address] });
