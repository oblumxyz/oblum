import { poseidon1, poseidon2, poseidon3 } from "poseidon-lite";
import { encodeAbiParameters, keccak256 } from "viem";

/** Order of the BN254 scalar field: every secret, label and commitment is a number below it. */
export const F = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;
export const H2 = (a: bigint, b: bigint): bigint => poseidon2([a, b]);
export const H3 = (a: bigint, b: bigint, c: bigint): bigint => poseidon3([a, b, c]);

/** Commitment of a note: what the pool's tree stores. */
export const commitmentOf = (value: bigint, label: bigint, precommitment: bigint) => H3(value, label, precommitment);
/** What the pool records as spent. */
export const nullifierHashOf = (nullifier: bigint) => poseidon1([nullifier]);

export type Withdrawal = { processooor: `0x${string}`; data: `0x${string}` };

/** Binds a proof to exactly one instruction: changing any byte of `data` changes this number and the proof no longer fits. */
export function contextOf(w: Withdrawal, scope: bigint): bigint {
  const enc = encodeAbiParameters([{ type: "tuple", components: [{ type: "address" }, { type: "bytes" }] }, { type: "uint256" }], [[w.processooor, w.data], scope]);
  return BigInt(keccak256(enc)) % F;
}
