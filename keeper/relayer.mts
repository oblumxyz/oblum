/*
 * The relayer. Takes finished orders from browsers and sends them from its own address, so the trader's wallet does not appear. It
 * cannot change an order: recipient, minimum, fee and deadline are sealed in the proof. Orders that allow matching wait a short
 * while for an opposite one; if none comes, or matching is not possible at that moment, they are swapped.
 *
 *   OBLUM_RELAYER_KEY_FILE=… OBLUM_RELAYER_ORIGIN=https://… npm run relayer -- --send
 *
 * OBLUM_RELAYER_KEY_FILE  path of a file holding the relayer's private key (an account with a little ETH, used for nothing else)
 * OBLUM_RELAYER_ORIGIN    the website allowed to call it
 * OBLUM_RELAYER_PORT      default 7330, bound to 127.0.0.1; put a TLS proxy in front
 * OBLUM_RELAYER_FEES      optional minimum per asset in its smallest unit, as JSON, e.g. {"USDG":"100000"}. The fee asked is never
 *                         below what the gas costs at the moment
 * OBLUM_RELAYER_MARGIN    percent the fee must bring on top of the gas (default 20)
 * OBLUM_MATCH_SECONDS     how long an order waits for an opposite one (default 20)
 * OBLUM_TRUST_PROXY       "1" only behind your own proxy: count callers by the last X-Forwarded-For entry
 * Before sending it runs the exact call and reads its own balance before and after: an order whose fee does not really arrive, or does
 * not cover the gas and the margin, is refused, whatever it declares. What stays open: a trader can spend the same note elsewhere
 * after the check, and the relayer then pays for one failed transaction.
 * Without --send it checks orders and answers, and sends nothing. It writes no order, amount or IP address to its log.
 */
import { createServer, type IncomingMessage } from "node:http";
import { decodeAbiParameters, encodeFunctionData, type Hex } from "viem";
import { ASSETS, byAddress } from "@/config/assets";
import { CHAIN } from "@/config/brand";
import { CONTRACTS, contractsLive } from "@/config/contracts";
import { EXECUTOR_ABI, VAULT_ABI } from "@/lib/abi";
import { rpc } from "@/lib/feeds/rpc";
import { Busy, askFee, pays } from "@/lib/server/gain";
import { ethCallFrom } from "./call.mts";
import { accountFrom, receipt, sender } from "./lib.mts";

const send = process.argv.includes("--send");
const account = accountFrom("OBLUM_RELAYER_KEY_FILE");
if (!contractsLive() || !account) {
  console.error(contractsLive() ? "OBLUM_RELAYER_KEY_FILE is not set." : "The contracts are not deployed yet (src/config/contracts.ts).");
  process.exit(2);
}
const me = account.address.toLowerCase();
const out = sender(account);
const fees = JSON.parse(process.env.OBLUM_RELAYER_FEES ?? "{}") as Record<string, string>;
const marginPct = Number(process.env.OBLUM_RELAYER_MARGIN ?? 20);
if (!Number.isInteger(marginPct) || marginPct < 0 || marginPct > 1_000) throw new Error("OBLUM_RELAYER_MARGIN must be a whole number of percent.");
const terms = { executor: CONTRACTS.executor as Hex, weth: ASSETS.find((a) => a.symbol === "WETH")!.address, marginBps: BigInt(marginPct) * 100n };
const busy = new Busy();
/** What to ask right now. An asset without a current price is left out, and the app does not offer the relayer for it. */
let asked = { at: 0, fees: {} as Record<string, string> };
async function currentFees() {
  if (Date.now() - asked.at < 15_000) return asked.fees;
  const list = await Promise.all(ASSETS.map(async (a) => [a.symbol, await askFee(rpc, terms, a.address, BigInt(fees[a.symbol] ?? "0")).then(String, () => null)] as const));
  asked = { at: Date.now(), fees: Object.fromEntries(list.filter((x): x is [typeof x[0], string] => x[1] !== null)) };
  return asked.fees;
}
const windowSec = Number(process.env.OBLUM_MATCH_SECONDS ?? 20);
const origin = process.env.OBLUM_RELAYER_ORIGIN ?? "";

type Order = { tokenIn: Hex; withdrawal: { processooor: Hex; data: Hex }; proof: { pA: bigint[]; pB: bigint[][]; pC: bigint[]; pubSignals: bigint[] } };
type Waiting = { order: Order; tokenOut: string; done: (r: { tx: Hex } | { error: string }) => void; timer: NodeJS.Timeout };
const A = { type: "address" } as const;
const U = { type: "uint256" } as const;
const SWAP = [{ type: "tuple", components: [{ name: "tokenOut", ...A }, { name: "minOut", ...U }, { name: "precommitment", ...U }, { name: "exitAddress", ...A }, { name: "relayer", ...A }, { name: "relayFee", ...U }, { name: "deadline", ...U }, { name: "path", type: "bytes" }, { name: "allowCross", type: "bool" }] }] as const;
const EXIT = [{ type: "tuple", components: [{ name: "recipient", ...A }, { name: "relayer", ...A }, { name: "relayFee", ...U }, { name: "deadline", ...U }, { name: "unwrap", type: "bool" }] }] as const;

const num = (v: unknown) => {
  if (typeof v !== "string" || !/^\d{1,78}$/.test(v)) throw new Error("bad number");
  return BigInt(v);
};
function readOrder(x: unknown): Order {
  const o = x as { tokenIn: string; withdrawal: { processooor: string; data: string }; proof: Record<"pA" | "pC" | "pubSignals", unknown[]> & { pB: unknown[][] } };
  if (!byAddress(o.tokenIn) || !/^0x[0-9a-fA-F]{40}$/.test(o.withdrawal.processooor) || !/^0x([0-9a-fA-F]{2}){1,1500}$/.test(o.withdrawal.data)) throw new Error("bad order");
  const list = (l: unknown[], n: number) => {
    if (!Array.isArray(l) || l.length !== n) throw new Error("bad proof");
    return l.map(num);
  };
  return { tokenIn: byAddress(o.tokenIn)!.address, withdrawal: o.withdrawal as Order["withdrawal"], proof: { pA: list(o.proof.pA, 2), pB: [list(o.proof.pB[0] as unknown[], 2), list(o.proof.pB[1] as unknown[], 2)], pC: list(o.proof.pC, 2), pubSignals: list(o.proof.pubSignals, 8) } };
}
const swapData = (o: Order) => encodeFunctionData({ abi: EXECUTOR_ABI, functionName: "swap", args: [o as never] });
const exitData = (o: Order) => encodeFunctionData({ abi: VAULT_ABI, functionName: "exit", args: [o.tokenIn, o.withdrawal, o.proof as never] });
const crossData = (a: Order, b: Order) => encodeFunctionData({ abi: EXECUTOR_ABI, functionName: "cross", args: [a as never, b as never] });

/** Tries the call; sends it only when the chain accepts it. */
async function carry(to: Hex, data: Hex, paidIn: Hex[]): Promise<{ tx: Hex } | { error: string }> {
  const why = await ethCallFrom(me, to, data);
  if (why) return { error: why };
  const worth = await pays(rpc, terms, account!.address, to, data, paidIn).catch(() => null);
  if (worth === null) return { error: "The relayer cannot price this order right now. Nothing was sent." };
  if (!worth) return { error: "The relayer's fee would not cover the gas. Nothing was sent; ask for a new quote." };
  if (!send) return { error: "This relayer only checks orders at the moment. Nothing was sent." };
  try {
    const tx = await out(to, data);
    console.log(`sent ${tx}`);
    return { tx };
  } catch {
    return { error: "The order was accepted but could not be sent. Nothing was spent; try again." };
  }
}

const waiting: Waiting[] = [];
async function take(body: { kind?: string; order?: unknown }): Promise<{ tx: Hex } | { error: string }> {
  let o: Order;
  let fee: bigint;
  let tokenOut = "";
  let match = false;
  try {
    o = readOrder(body.order);
    if (body.kind === "swap") {
      if (o.withdrawal.processooor.toLowerCase() !== CONTRACTS.executor.toLowerCase()) throw new Error("bad order");
      const [d] = decodeAbiParameters(SWAP, o.withdrawal.data);
      if (d.relayer.toLowerCase() !== me) return { error: "The order names another relayer." };
      fee = d.relayFee;
      tokenOut = d.tokenOut.toLowerCase();
      match = d.allowCross;
    } else if (body.kind === "exit") {
      if (o.withdrawal.processooor.toLowerCase() !== CONTRACTS.vault.toLowerCase()) throw new Error("bad order");
      const [d] = decodeAbiParameters(EXIT, o.withdrawal.data);
      if (d.relayer.toLowerCase() !== me) return { error: "The order names another relayer." };
      fee = d.relayFee;
    } else throw new Error("bad order");
  } catch {
    return { error: "This is not an OBLUM order." };
  }
  if (fee < BigInt(fees[byAddress(o.tokenIn)!.symbol] ?? "0")) return { error: "The relayer's fee is too low." };
  const note = o.proof.pubSignals[1];
  if (!busy.take(note)) return { error: "An order for this note is already on its way." };
  let sent = false;
  try {
    const r = await place(body.kind, o, tokenOut, match);
    sent = "tx" in r;
    return r;
  } finally {
    if (!sent) busy.free(note); // a sent one stays taken until long after its block
  }
}

async function place(kind: string | undefined, o: Order, tokenOut: string, match: boolean): Promise<{ tx: Hex } | { error: string }> {
  if (kind === "exit") return carry(CONTRACTS.vault as Hex, exitData(o), [o.tokenIn]);
  if (!match) return carry(CONTRACTS.executor as Hex, swapData(o), [o.tokenIn]);

  const why = await ethCallFrom(me, CONTRACTS.executor, swapData(o));
  if (why) return { error: why };
  const i = waiting.findIndex((w) => w.tokenOut === o.tokenIn.toLowerCase() && w.order.tokenIn.toLowerCase() === tokenOut);
  if (i >= 0) {
    const other = waiting.splice(i, 1)[0];
    clearTimeout(other.timer);
    const both = await carry(CONTRACTS.executor as Hex, crossData(other.order, o), [other.order.tokenIn, o.tokenIn]);
    if ("tx" in both) {
      other.done(both);
      return both;
    }
    // Matching was not possible right now (an old price, a closed market): each order goes its own way.
    other.done(await carry(CONTRACTS.executor as Hex, swapData(other.order), [other.order.tokenIn]));
    return carry(CONTRACTS.executor as Hex, swapData(o), [o.tokenIn]);
  }
  if (waiting.length >= 50) return carry(CONTRACTS.executor as Hex, swapData(o), [o.tokenIn]);
  return new Promise((done) => {
    const w: Waiting = { order: o, tokenOut, done, timer: setTimeout(async () => {
      waiting.splice(waiting.indexOf(w), 1);
      done(await carry(CONTRACTS.executor as Hex, swapData(o), [o.tokenIn]));
    }, windowSec * 1000) };
    waiting.push(w);
  });
}

async function text(req: IncomingMessage): Promise<string | null> {
  let s = "";
  for await (const c of req) {
    s += c;
    if (s.length > 12_000) return null;
  }
  return s;
}
/* Ten orders a minute per caller, counted in memory only. */
const seen = new Map<string, { n: number; at: number }>();
function tooFast(req: IncomingMessage) {
  const fwd = process.env.OBLUM_TRUST_PROXY === "1" ? String(req.headers["x-forwarded-for"] ?? "").split(",").at(-1)?.trim() : "";
  const id = fwd || req.socket.remoteAddress || "?";
  const now = Date.now();
  if (seen.size > 5_000) seen.clear();
  const e = seen.get(id);
  if (!e || now - e.at > 60_000) return void seen.set(id, { n: 1, at: now });
  return ++e.n > 10;
}

const port = Number(process.env.OBLUM_RELAYER_PORT ?? 7330);
const server = createServer(async (req, res) => {
  const say = (code: number, body: unknown) => res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store", ...(origin ? { "access-control-allow-origin": origin, vary: "origin" } : {}), "access-control-allow-headers": "content-type" }).end(JSON.stringify(body));
  try {
    if (req.method === "OPTIONS") return say(204, "");
    if (req.method === "GET" && req.url === "/info") return say(200, { relayer: account.address, chainId: CHAIN.id, fees: await currentFees(), crossWindowSec: windowSec, sending: send });
    if (req.method !== "POST" || req.url !== "/order") return say(404, { error: "Not found." });
    if (tooFast(req)) return say(429, { error: "Too many orders. Wait a minute." });
    const raw = await text(req);
    if (raw === null) return say(413, { error: "Too large." });
    let body: { kind?: string; order?: unknown };
    try {
      body = JSON.parse(raw);
    } catch {
      return say(400, { error: "Not JSON." });
    }
    const r = await take(body);
    if ("tx" in r) await receipt(r.tx, 20);
    return say("tx" in r ? 200 : 400, r);
  } catch {
    return say(500, { error: "The relayer failed. Nothing was sent." });
  }
});
server.listen(port, "127.0.0.1", () => console.log(`relayer ${account.address} on 127.0.0.1:${port}${send ? "" : ", checking only"}`));
