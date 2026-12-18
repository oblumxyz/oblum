import { allowPublic, tooMany } from "@/lib/guard";
import { fail, ok } from "@/lib/server/respond";
import { getState } from "@/lib/server/state";
import { getStore } from "@/lib/server/store";

export const dynamic = "force-dynamic";
export const maxDuration = 45;

/* GET /api/state: limits, balances, set sizes, fees and prices per asset, read from the chain. */
export async function GET(request: Request) {
  if (!(await allowPublic(getStore(), request, "state", 60, 1200))) return tooMany();
  try {
    return ok(await getState(), 10);
  } catch (e) {
    return fail(e);
  }
}
