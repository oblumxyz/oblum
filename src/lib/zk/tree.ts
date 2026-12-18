import { LeanIMT } from "@zk-kit/lean-imt";
import { H2 } from "./field";

export const MAX_DEPTH = 32;
export type Path = { root: bigint; index: bigint; depth: bigint; siblings: bigint[] };

export function treeOf(leaves: bigint[]): LeanIMT<bigint> {
  const t = new LeanIMT<bigint>((a, b) => H2(a, b));
  if (leaves.length) t.insertMany(leaves);
  return t;
}

/** Merkle path in the shape the circuit wants: siblings padded with zeros to 32 levels. */
export function pathOf(tree: LeanIMT<bigint>, leaf: bigint): Path {
  const at = tree.indexOf(leaf);
  if (at < 0) throw new Error("This note is not in the tree yet.");
  const p = tree.generateProof(at);
  const siblings = p.siblings.concat(Array<bigint>(MAX_DEPTH - p.siblings.length).fill(0n));
  // For a tree with a single leaf the library returns NaN as the index.
  return { root: p.root, index: BigInt(p.index || 0), depth: BigInt(tree.depth), siblings };
}
