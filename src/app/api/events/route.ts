import { allowPublic, tooMany } from "@/lib/guard";
import { allEvents, shape } from "@/lib/server/events";
import { fail, ok } from "@/lib/server/respond";
import { getStore } from "@/lib/server/store";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/* GET /api/events: every public note event, the same list for everyone. The browser finds its own notes in it; the server never
 * learns which ones. */
export async function GET(request: Request) {
  if (!(await allowPublic(getStore(), request, "events", 60, 1200))) return tooMany();
  try {
    const { events, block } = await allEvents();
    return ok(shape(events, block), 3);
  } catch (e) {
    return fail(e);
  }
}
