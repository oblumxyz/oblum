declare module "snarkjs" {
  type Proof = { pi_a: string[]; pi_b: string[][]; pi_c: string[]; protocol: string; curve: string };
  export const groth16: {
    fullProve(input: unknown, wasm: Uint8Array, zkey: Uint8Array, logger?: unknown, wtnsOptions?: unknown, proverOptions?: { singleThread?: boolean }): Promise<{ proof: Proof; publicSignals: string[] }>;
    verify(vkey: unknown, publicSignals: string[], proof: Proof): Promise<boolean>;
  };
}
