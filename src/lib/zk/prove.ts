import { contextOf, type Withdrawal } from "./field";
import type { Path } from "./tree";

export type Groth16 = { pA: [string, string]; pB: [[string, string], [string, string]]; pC: [string, string]; pubSignals: string[] };

export type WithdrawInput = {
  value: bigint; // withdrawn now
  existingValue: bigint;
  label: bigint;
  existing: { nullifier: bigint; secret: bigint };
  next: { nullifier: bigint; secret: bigint };
  state: Path;
  set: Path;
  context: bigint;
};

/** Circuit inputs of a withdrawal, with the names the published circuit uses. */
export function withdrawSignals(i: WithdrawInput) {
  return {
    withdrawnValue: i.value, stateRoot: i.state.root, stateTreeDepth: i.state.depth, ASPRoot: i.set.root, ASPTreeDepth: i.set.depth, context: i.context,
    label: i.label, existingValue: i.existingValue, existingNullifier: i.existing.nullifier, existingSecret: i.existing.secret,
    newNullifier: i.next.nullifier, newSecret: i.next.secret,
    stateSiblings: i.state.siblings, stateIndex: i.state.index, ASPSiblings: i.set.siblings, ASPIndex: i.set.index,
  };
}
export const commitmentSignals = (n: { value: bigint; label: bigint; nullifier: bigint; secret: bigint }) => ({ value: n.value, label: n.label, nullifier: n.nullifier, secret: n.secret });

type Raw = { proof: { pi_a: string[]; pi_b: string[][]; pi_c: string[] }; publicSignals: string[] };
/** snarkjs output in the order the Solidity verifier reads (the two halves of pi_b are swapped). */
export function toSolidity({ proof: p, publicSignals }: Raw): Groth16 {
  return { pA: [p.pi_a[0], p.pi_a[1]], pB: [[p.pi_b[0][1], p.pi_b[0][0]], [p.pi_b[1][1], p.pi_b[1][0]]], pC: [p.pi_c[0], p.pi_c[1]], pubSignals: publicSignals };
}
export const big = (g: Groth16) => ({
  pA: g.pA.map(BigInt) as [bigint, bigint],
  pB: g.pB.map((r) => r.map(BigInt)) as [[bigint, bigint], [bigint, bigint]],
  pC: g.pC.map(BigInt) as [bigint, bigint],
  pubSignals: g.pubSignals.map(BigInt),
});
export { contextOf, type Withdrawal };

/** Proving files, served by this site and checked against these sha256 sums before use. */
export const ZK_FILES = {
  withdraw: {
    wasm: { path: "/zk/withdraw.wasm", sha256: "36cda22791def3d520a55c0fc808369cd5849532a75fab65686e666ed3d55c10", bytes: 2_607_967 },
    zkey: { path: "/zk/withdraw.zkey", sha256: "2a893b42174c813566e5c40c715a8b90cd49fc4ecf384e3a6024158c3d6de677", bytes: 17_793_015 },
  },
  commitment: {
    wasm: { path: "/zk/commitment.wasm", sha256: "254d2130607182fd6fd1aee67971526b13cfe178c88e360da96dce92663828d8", bytes: 2_380_442 },
    zkey: { path: "/zk/commitment.zkey", sha256: "494ae92d64098fda2a5649690ddc5821fcd7449ca5fe8ef99ee7447544d7e1f3", bytes: 901_233 },
  },
} as const;
export type Circuit = keyof typeof ZK_FILES;
