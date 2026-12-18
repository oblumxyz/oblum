import { NextResponse } from "next/server";
import { allowPublic, readJson, tooMany } from "@/lib/guard";
import { checkTx } from "@/lib/server/proofs";
import { bad, fail, ok } from "@/lib/server/respond";
import { getStore } from "@/lib/server/store";

export const dynamic = "force-dynamic";

/* POST /api/tx {hash}: takes an OBLUM transaction apart and has every proof in it checked again by the verifier contract. The hash
 * travels in the body, so it does not end up in an access log next to an IP address. */
export async function POST(request: Request) {
  if (!(await allowPublic(getStore(), request, "tx", 30, 400))) return tooMany();
  const hash = (await readJson<{ hash?: string }>(request, 400))?.hash;
  if (typeof hash !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(hash)) return bad("A transaction hash is 0x followed by 64 characters.");
  try {
    const r = await checkTx(hash);
    return r ? ok(r, 0) : NextResponse.json({ error: "This transaction is not on Robinhood Chain." }, { status: 404 });
  } catch (e) {
    return fail(e);
  }
}
