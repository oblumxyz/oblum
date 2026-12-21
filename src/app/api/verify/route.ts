import { allowPublic, readBody, tooLarge, tooMany } from "@/lib/guard";
import { checkProof, readProof } from "@/lib/server/proofs";
import { bad, fail, ok } from "@/lib/server/respond";
import { getStore } from "@/lib/server/store";

export const dynamic = "force-dynamic";

/* POST /api/verify with a proof: asks the Solidity verifier on Robinhood Chain (eth_call). The proof is not stored. */
export async function POST(request: Request) {
  if (!(await allowPublic(getStore(), request, "verify", 30, 400))) return tooMany();
  const body = await readBody<unknown>(request, 12_000);
  if (!body.ok) return body.tooLarge ? tooLarge() : bad("This is not valid JSON.");
  const p = readProof(body.value);
  if (!p) return bad("This is not a Groth16 proof with 8 or 4 public signals.");
  try {
    const r = await checkProof(p.kind, p.proof);
    return ok({ accepted: r.ok, circuit: p.kind, checkedBy: r.where, verifier: r.verifier }, 0);
  } catch (e) {
    return fail(e);
  }
}
