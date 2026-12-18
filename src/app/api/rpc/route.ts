import { NextResponse } from "next/server";
import { RpcError, rpc, rpcBatch } from "@/lib/feeds/rpc";
import { readCapped } from "@/lib/guard";
import { clientIp } from "@/lib/netkey";
import { spend } from "@/lib/ratelimit";
import { BUDGET, MAX_BODY, MAX_LOCAL_BODY, runRelay, type Call } from "@/lib/relay";
import { getStore } from "@/lib/server/store";
import { publicError } from "@/lib/server/public-error";

export const dynamic = "force-dynamic";

/*
 * JSON-RPC relay for the browser. Some networks intercept the chain's public RPC host, so the site reads through its own server
 * first. A cost budget per network (IPv6 per /64) and a site-wide ceiling keep the RPC quota within its limits. Rules live in
 * src/lib/relay.ts; error text follows src/lib/feeds/rpc-errors.ts (fixed strings only, revert data as validated hex).
 */
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

export async function POST(request: Request) {
  const local = LOCAL_HOST.test(request.headers.get("host") ?? "");
  const most = local ? MAX_LOCAL_BODY : MAX_BODY;
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > most) return NextResponse.json({ error: "Request too large." }, { status: 413 });
  const text = await readCapped(request, most).catch(() => "");
  if (text === null) return NextResponse.json({ error: "Request too large." }, { status: 413 });
  let body: Call | Call[];
  try {
    body = JSON.parse(text) as Call | Call[];
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const store = getStore();
  const ip = clientIp(request);
  const out = await runRelay(
    body,
    {
      charge: async (units) => {
        if (!(await spend(store, "rpc", ip, units, BUDGET.units, BUDGET.windowSec, { aggregate: true }))) return "Too many chain reads from your network. Slow down a little.";
        if (!(await spend(store, "rpc-site", "all", units, BUDGET.siteUnits, BUDGET.windowSec))) return "The relay is busy. Try again shortly.";
        return null;
      },
      one: async (method, params) => {
        try {
          return { result: await rpc<unknown>(method, params) };
        } catch (error) {
          // RpcError messages are fixed strings (rpc-errors.ts); a revert carries only validated hex data.
          if (error instanceof RpcError && error.revert) return { error: { code: 3, message: "execution reverted", ...(error.data ? { data: error.data } : {}) } };
          publicError("relay", error);
          if (error instanceof RpcError) return { error: { code: -32000, message: "RPC refused the request" } };
          return { down: true };
        }
      },
      many: (calls) => rpcBatch<unknown>(calls),
    },
    local,
  );
  return NextResponse.json(out.body, { status: out.status, headers: { "cache-control": "no-store" } });
}
