/*
 * End to end on a local fork: deploy the plan of src/lib/deployPlan.ts, then deposit, check, trade, match, leave, ragequit, restore and verify through
 * the site, with real proofs made in the browser. It also records every request the browser makes and fails if one of them names two
 * of the visitor's private things, or one of them together with the visitor's wallet (see "private lookups" at the end).
 *
 *   1. node scripts/rpc-relay.mjs 49472 &  anvil --fork-url http://127.0.0.1:49472 --chain-id 4663 --port 7321
 *   2. NODE_OPTIONS=--conditions=react-server tsx e2e/setup.mts <dir>      writes keys, addresses and env values for the build
 *   3. build and start the site with those values, start the relayer, then run this with the same <dir>
 * Use a fork made in the last few minutes: the public RPC forgets old state (10,000 blocks were already gone when measured), and the
 * first swap then fails with "The chain could not be reached". Setting up again means building again, the addresses are built in.
 * OBLUM_PLAYWRIGHT: path of a playwright module if it is not installed here.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { encodeFunctionData, type Hex } from "viem";
import { ASSETS, bySymbol } from "@/config/assets";
import { FACTORY_ABI, VAULT_ABI } from "@/lib/abi";
import { oneTimeAddress } from "@/lib/app/onetime";
import creation from "@/lib/contracts/creation.json";
import { deployPlan } from "@/lib/deployPlan";
import { poolEvents } from "@/lib/app/orders";
import type { EventFeed } from "@/lib/server/events";
import { unseal } from "@/lib/zk/backup";
import { nullifierHashOf } from "@/lib/zk/field";
import { entrySecrets, exitAddress, recover, totalOf } from "@/lib/zk/notes";
import { actAs, anyAddress, approve, balance, chain, mined, sendAs, transfer, walletScript } from "./local.mts";

const dir = process.argv[2];
const SITE = process.env.E2E_SITE ?? "http://127.0.0.1:7320";
const S = JSON.parse(readFileSync(join(dir, "setup.json"), "utf8"));
const CFG = S.config as { vault: Hex; executor: Hex; factory: Hex; pools: Record<string, Hex> };
const { chromium } = createRequire(import.meta.url)(process.env.OBLUM_PLAYWRIGHT ?? "playwright");
const USDG = bySymbol("USDG")!, WETH = bySymbol("WETH")!, NVDA = bySymbol("NVDA")!;
const PASS = "a long enough password";
let fails = 0, passes = 0;
const ok = (name: string, cond: unknown, detail: unknown = "") => {
  if (cond) passes++;
  else fails++;
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${detail !== "" ? `  (${detail})` : ""}`);
};

/* eslint-disable @typescript-eslint/no-explicit-any */
type Req = { url: string; body: string; who: string };
const requests: Req[] = [];
const sent: Record<string, { hash: string; gas: number; from: string }[]> = {};
const browser = await chromium.launch({ channel: "chrome" });

async function visitor(who: string, address: Hex) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  ctx.on("request", (r: any) => requests.push({ url: r.url(), body: r.postData() ?? "", who }));
  page.on("pageerror", (e: Error) => ok(`${who}: no page error`, false, e.message));
  page.on("console", (m: any) => m.type() === "error" && !/favicon/.test(m.text()) && console.log(`     [${who} console] ${m.text().slice(0, 160)}`));
  sent[who] = [];
  await ctx.exposeFunction("__wallet", async (raw: string) => {
    const { method, params } = JSON.parse(raw);
    try {
      if (method === "eth_sendTransaction") {
        const hash = await chain<string>("eth_sendTransaction", [params[0]]);
        const r = await mined(hash);
        sent[who].push({ hash, gas: Number(BigInt(r.gasUsed)), from: params[0].from });
        return JSON.stringify({ result: hash });
      }
      return JSON.stringify({ error: { code: -32601, message: `unsupported ${method}` } });
    } catch (e) {
      return JSON.stringify({ error: { code: -32000, message: (e as Error).message } });
    }
  });
  await ctx.addInitScript(walletScript(address));
  return { ctx, page, address, who };
}
type V = Awaited<ReturnType<typeof visitor>>;
const T = (v: V, id: string) => v.page.getByTestId(id);
/** On streamed pages the same markup can exist twice for a moment; only the visible one counts. */
const seen = (page: any, id: string) => page.locator(`[data-testid="${id}"]:visible`).first();
async function connect(v: V, path: string, button: string) {
  await v.page.goto(SITE + path, { waitUntil: "load" });
  await T(v, button).first().click();
  await v.page.getByRole("button", { name: /MetaMask/ }).first().click();
}
/** Waits for the running action to end and returns its last line. */
async function settled(v: V, scope: any = v.page, ms = 120_000): Promise<{ state: string; line: string }> {
  const s = scope.getByTestId("action-status").last();
  await s.waitFor({ timeout: 20_000 });
  const until = Date.now() + ms;
  for (;;) {
    const state = await s.getAttribute("data-state").catch(() => null);
    if (state === "done" || state === "fail") return { state, line: (await s.innerText()).trim() };
    if (Date.now() > until) return { state: "timeout", line: await s.innerText().catch(() => "") };
    await v.page.waitForTimeout(150);
  }
}
const shows = async (v: V, id: string, want: RegExp, ms = 40_000) => {
  const until = Date.now() + ms;
  let last = "";
  while (Date.now() < until) {
    last = await T(v, id).first().innerText().catch(() => "");
    if (want.test(last)) return last;
    await v.page.waitForTimeout(250);
  }
  return `NOT SHOWN, last: ${last}`;
};
async function makeKeys(v: V) {
  await T(v, "new-pass").fill(PASS);
  await T(v, "new-pass2").fill(PASS);
  await T(v, "make-keys").click();
  const [d] = await Promise.all([v.page.waitForEvent("download"), T(v, "backup-save").click()]);
  const path = join(dir, `${v.who}-backup.json`);
  await d.saveAs(path);
  return path;
}
async function deposit(v: V, symbol: string, amount: string) {
  await T(v, "tab-Deposit").click();
  await T(v, "dep-asset").locator(`[data-asset="${symbol}"]`).click();
  await T(v, "dep-amount").fill(amount);
  await T(v, "dep-go").click();
  return settled(v);
}
async function pick(v: V, symbol: string, nth = 0) {
  await T(v, "note-picker").locator(`[data-asset="${symbol}"]`).nth(nth).click();
}
async function trade(v: V, from: string, to: string, amount: string, o: { cross?: boolean; relay?: boolean; wait?: boolean; nth?: number } = {}) {
  await T(v, "tab-Trade").click();
  await pick(v, from, o.nth);
  await T(v, "trade-amount").fill(amount);
  await T(v, "trade-out").locator(`[data-asset="${to}"]`).click();
  await T(v, "trade-cross").setChecked(Boolean(o.cross));
  await T(v, "use-relayer").setChecked(o.relay !== false);
  await T(v, "trade-go").click();
  if (o.wait === false) {
    for (let k = 0; k < 3; k++) {
      await v.page.waitForFunction(() => /Handed to the relayer|press Trade again/.test(document.querySelector('[data-testid="action-status"]')?.textContent ?? ""), undefined, { timeout: 90_000 });
      if (!/press Trade again/.test(await T(v, "action-status").last().innerText())) break;
      await T(v, "trade-go").click();
      await v.page.waitForTimeout(300);
    }
    return { state: "", line: "" };
  }
  let r = await settled(v);
  // The price moved since the snapshot: the form shows the new number and wants another click.
  for (let k = 0; k < 3 && /press Trade again/.test(r.line); k++) {
    await T(v, "trade-go").click();
    r = await settled(v);
  }
  return r;
}
const keeper = (args: string[]) =>
  execFileSync("npx", ["tsx", "keeper/associate.mts", ...args], { encoding: "utf8", env: { ...process.env, ...S.env, NODE_OPTIONS: "--conditions=react-server", OBLUM_BLOCKED_FILE: join(dir, "blocked.txt"), OBLUM_REVIEWED_FILE: join(dir, "reviewed.txt"), OBLUM_PUBLISHER_KEY_FILE: join(dir, "publisher.key"), OBLUM_WAIT_BLOCKS: "0" } });

/* ---------- deploy ---------- */
await actAs(S.deployer, 100n);
const plan = deployPlan(creation, S.deployer, 0, S.roles);
let gas = 0, landed = true;
for (const x of plan.steps) {
  const hash = await chain<string>("eth_sendTransaction", [{ from: S.deployer, ...(x.contract ? {} : { to: x.address }), data: x.data, gas: "0x989680" }]);
  const r = (await mined(hash)) as { status: string; gasUsed: string; contractAddress?: string };
  gas += Number(BigInt(r.gasUsed));
  if (r.status !== "0x1" || (x.contract && r.contractAddress?.toLowerCase() !== x.address.toLowerCase())) landed = false;
}
ok("fifteen deploy transactions, each at the address computed beforehand", landed && plan.steps.length === 15 && plan.addresses.vault === S.config.vault, `gas ${gas}`);
writeFileSync(join(dir, "config.json"), JSON.stringify(S.config));
const check = execFileSync("node", ["scripts/verify-deployment.mjs", "--config", join(dir, "config.json")], { encoding: "utf8", env: { ...process.env, VERIFY_RPC_URL: S.env.NEXT_PUBLIC_ROBINHOOD_RPC_URL } });
ok("verify-deployment passes on it", /Every check passed/.test(check), `${(check.match(/^PASS/gm) ?? []).length} checks`);

/* ---------- people and tokens ---------- */
const alice: Hex = S.alice, carol: Hex = S.carol, bob: Hex = S.bob, blocked: Hex = S.blocked;
for (const a of [alice, carol, bob, blocked]) await actAs(a);
const whale = WETH.pool as Hex; // the WETH/USDG pool itself lends a few tokens on this throwaway chain
await actAs(whale);
await transfer(USDG.address, whale, alice, 1_000_000_000n);
for (const a of [bob, blocked]) await transfer(USDG.address, whale, a, 400_000_000n);
await transfer(WETH.address, whale, carol, 10n ** 18n);

/* ---------- alice ---------- */
const A = await visitor("alice", alice);
await connect(A, "/app", "app-connect-btn");
const backup = await makeKeys(A);
ok("the backup file holds no plain key", !/master|0x[0-9a-f]{60}/i.test(readFileSync(backup, "utf8")));
let r = await deposit(A, "USDG", "100");
ok("deposit 100 USDG from the wallet", r.state === "done", r.line);
r = await deposit(A, "USDG", "50");
ok("deposit 50 USDG from the wallet", r.state === "done", r.line);
ok("both notes are counted", /150/.test(await shows(A, "bal-USDG", /150/)));
const master = await unseal(JSON.parse(readFileSync(backup, "utf8")), PASS);
const scopes = Object.fromEntries((await (await fetch(`${SITE}/api/state`)).json()).assets.map((a: any) => [a.symbol, BigInt(a.scope)])) as Record<string, bigint>;

// Bob copies the lock of alice's first note with more money, the blocked address deposits too.
const pre0 = entrySecrets(master, scopes.USDG, 0).precommitment;
for (const [who, amount, pre] of [[bob, 200_000_000n, pre0], [blocked, 20_000_000n, 12345n]] as const) {
  await approve(USDG.address, who, CFG.vault, amount);
  await sendAs(who, CFG.vault, encodeFunctionData({ abi: VAULT_ABI, functionName: "deposit", args: [USDG.address, amount, pre, who] }));
}
// The blocked address also tries the way through a one-time address: it funds one and turns it into a note itself.
const hidden = oneTimeAddress(CFG.factory, CFG.vault, USDG.address, 777n, bob);
await transfer(USDG.address, blocked, hidden, 30_000_000n);
await sendAs(blocked, CFG.factory, encodeFunctionData({ abi: FACTORY_ABI, functionName: "collect", args: [USDG.address, 777n, bob] }));
await T(A, "tab-Notes").click();
ok("a copied deposit is shown as not spendable", /200 USDG/.test(await shows(A, "copies", /200/)));
ok("and is not added to the balance", /^150$/.test((await T(A, "bal-USDG").innerText()).trim()), await T(A, "bal-USDG").innerText());

// Two one-time addresses; each is checked on its own.
await T(A, "tab-Deposit").click();
await T(A, "dep-asset").locator('[data-asset="USDG"]').click();
await T(A, "dep-onetime-tab").click();
for (let i = 0; i < 2; i++) {
  await T(A, "onetime-make").click();
  await A.page.waitForFunction((n: number) => document.querySelectorAll('[data-testid="onetime-row"]').length === n, i + 1);
  await settled(A);
}
const oneTimes = (await T(A, "onetime-address").allInnerTexts()) as Hex[];
const derived = [2, 3].map((i) => oneTimeAddress(CFG.factory, CFG.vault, USDG.address, entrySecrets(master, scopes.USDG, i).precommitment, exitAddress(master, scopes.USDG, i)));
ok("the one-time addresses are the ones of notes 2 and 3", oneTimes.join() === derived.join(), oneTimes.length);
// One is paid by a plain wallet, the other by a contract, whose own source nobody can see.
for (const [i, t] of oneTimes.entries()) await transfer(USDG.address, i === 0 ? bob : whale, t, 25_000_000n);
for (let i = 0; i < 2; i++) {
  const row = T(A, "onetime-row").first();
  await row.getByTestId("onetime-check").click();
  const c = await settled(A, row);
  ok(`one-time address ${i + 1}: the transfer is seen`, /25/.test(c.line), c.line);
  await row.getByTestId("onetime-collect").click();
  await A.page.waitForFunction((n: number) => document.querySelectorAll('[data-testid="onetime-row"]').length === n, 1 - i, { timeout: 60_000 });
}
ok("both became notes, so the computed addresses are the factory's", /200/.test(await shows(A, "bal-USDG", /^200$/)));

/* ---------- the publisher ---------- */
writeFileSync(join(dir, "reviewed.txt"), "");
const dry = keeper([]);
ok("the publisher's program says what it would do and sends nothing", /would add 4 USDG/.test(dry) && /skip/.test(dry), dry.trim().split("\n").length + " lines");
const heldLabels = [...dry.matchAll(/^hold .* label (\d+): a contract sent money/gm)].map((m) => m[1]);
ok("money that came from a contract waits for a person", heldLabels.length === 1);
writeFileSync(join(dir, "reviewed.txt"), heldLabels.join("\n"));
const real = keeper(["--send"]);
ok("after the review it adds the checked deposits and skips the blocked one, also behind a one-time address", /added 5 USDG.* ok/.test(real) && (real.match(/skip/g) ?? []).length === 2 && /sent money to this one-time address/.test(real));

/* ---------- trades ---------- */
r = await (async () => { await shows(A, "set-USDG", /[1-9]/); return trade(A, "USDG", "NVDA", "40", { relay: true }); })();
ok("trade 40 USDG for NVDA through the relayer", r.state === "done", r.line);
ok("the NVDA note arrived", /^0\.\d+/.test(await shows(A, "bal-NVDA", /^0\.\d/)), await T(A, "bal-NVDA").innerText());
ok("the change stayed", /^160$/.test(await shows(A, "bal-USDG", /^160$/)));
r = await trade(A, "USDG", "WETH", "30", { relay: false });
ok("trade 30 USDG for WETH sent by the wallet", r.state === "done", r.line);
await shows(A, "bal-USDG", /^130$/);

/* ---------- the minimum of an order never comes from the snapshot ---------- */
{
  const sentBefore = sent.alice.length;
  const relayed = () => requests.filter((q) => /:7322\/order/.test(q.url)).length;
  const ordersBefore = relayed();
  // An old snapshot: NVDA 10% cheaper than the pool says now, so the screen promises too much.
  const old = async (route: any) => {
    const res = await route.fetch();
    const j = await res.json();
    const x = j.assets.find((y: any) => y.symbol === "NVDA");
    x.poolPrice = ((BigInt(x.poolPrice) * 9n) / 10n).toString();
    await route.fulfill({ response: res, json: j });
  };
  await A.page.route("**/api/state", old);
  await T(A, "tab-Trade").click();
  await pick(A, "USDG");
  await T(A, "trade-amount").fill("5");
  await T(A, "trade-out").locator('[data-asset="NVDA"]').click();
  await A.page.waitForTimeout(22_000); // one round of the state poll
  await T(A, "trade-go").click();
  const moved = await settled(A);
  ok("an old price on the screen: the new minimum is shown and another click is asked for", moved.state === "fail" && /press Trade again/.test(moved.line), moved.line);
  // Now the pools cannot be read at all.
  const blind = (route: any) => (/3850c7bd/.test(route.request().postData() ?? "") ? route.abort() : route.fallback());
  await A.page.route("**/*", blind);
  await T(A, "trade-go").click();
  const unread = await settled(A);
  ok("no fresh price: the trade is refused instead of using the snapshot", unread.state === "fail" && /could not be read/.test(unread.line), unread.line);
  ok("nothing was signed or handed over in either case", sent.alice.length === sentBefore && relayed() === ordersBefore);
  await A.page.unroute("**/*", blind);
  await A.page.unroute("**/api/state", old);
}

/* ---------- matching ---------- */
const C = await visitor("carol", carol);
await connect(C, "/app", "app-connect-btn");
await makeKeys(C);
r = await deposit(C, "WETH", "0.1");
ok("a second person deposits 0.1 WETH", r.state === "done", r.line);
keeper(["--send"]);
// On a real day the price may be too old to match; here the WETH feed is made fresh with its own last price.
await chain("anvil_setCode", [WETH.feed, S.mockFeed]);
const state = await (await fetch(`${SITE}/api/state`)).json();
const wethPrice = BigInt(state.assets[1].poolPrice);
const now = Number(BigInt((await chain<any>("eth_getBlockByNumber", ["latest", false])).timestamp));
await chain("anvil_setStorageAt", [WETH.feed, "0x0", `0x${"8".padStart(64, "0")}`]); // decimals
await chain("anvil_setStorageAt", [WETH.feed, "0x1", `0x${wethPrice.toString(16).padStart(64, "0")}`]);
await chain("anvil_setStorageAt", [WETH.feed, "0x2", `0x${now.toString(16).padStart(64, "0")}`]);
await T(C, "tab-Trade").click();
await C.page.waitForFunction(() => document.querySelector('[data-testid="note-picker"] [data-asset="WETH"]'), undefined, { timeout: 40_000 });
await trade(C, "WETH", "USDG", "0.01", { cross: true, wait: false });
await C.page.waitForFunction(() => /Handed to the relayer/.test(document.body.innerText), undefined, { timeout: 90_000 });
const a1 = await trade(A, "USDG", "WETH", "20", { cross: true });
const c1 = await settled(C);
ok("two opposite orders both settle", a1.state === "done" && c1.state === "done", `${a1.line} / ${c1.line}`);
const feed = (await (await fetch(`${SITE}/api/events`)).json()) as EventFeed;
const cross = await chain<any[]>("eth_getLogs", [{ address: CFG.executor, fromBlock: "0x" + S.config.deployBlock.toString(16), topics: ["0x" + S.crossedTopic] }]);
ok("they were matched in one transaction", cross.length === 1, cross[0]?.transactionHash);

/* ---------- leaving ---------- */
const fresh = anyAddress();
await T(A, "tab-Leave").click();
await shows(A, "bal-USDG", /^110$/);
await pick(A, "USDG");
await T(A, "exit-amount").fill("10");
await T(A, "exit-to").fill(fresh);
await T(A, "use-relayer").setChecked(true);
// Browser tampering: the same order with a fee of one unit. The relayer measures what it would earn and refuses; nothing is spent.
const RELAYER = S.env.NEXT_PUBLIC_OBLUM_RELAYER_URL as string;
const fees = (await (await fetch(`${RELAYER}/info`)).json()).fees as Record<string, string>;
const nextInfo = () => A.page.waitForResponse((x: any) => x.url().endsWith("/info"), { timeout: 60_000 });
await A.page.route("**/info", async (route: any) => {
  const real = await (await route.fetch()).json();
  await route.fulfill({ json: { ...real, fees: { ...real.fees, USDG: "1" } } });
});
await nextInfo();
await T(A, "exit-go").click();
r = await settled(A);
ok("the relayer refuses an order that would not pay its gas", r.state === "fail" && /would not cover the gas/.test(r.line), r.line);
ok("and nothing was paid out", (await balance(USDG.address, fresh)) === 0n);
await A.page.unroute("**/info");
await nextInfo();
const held0 = await balance(USDG.address, S.funded[1]);
await T(A, "exit-go").click();
r = await settled(A);
ok("withdraw 10 USDG to a new address through the relayer", r.state === "done", r.line);
const earned = (await balance(USDG.address, S.funded[1])) - held0;
ok("9.95 less what the relayer really earned arrived", earned > 1n && (await balance(USDG.address, fresh)) === 9_950_000n - earned, `${await balance(USDG.address, fresh)} + ${earned}, asked ${fees.USDG}`);
await shows(A, "bal-USDG", /^100$/);
const ether = anyAddress();
const wethSpends = async () => ((await (await fetch(`${SITE}/api/events`)).json()) as EventFeed).pools.WETH.spends.length;
const spentBefore = await wethSpends();
await pick(A, "WETH");
await T(A, "exit-amount").fill("0.002");
await T(A, "exit-to").fill(ether);
await T(A, "exit-eth").setChecked(true);
await T(A, "use-relayer").setChecked(false);
await T(A, "exit-go").click();
r = await settled(A);
const gotEth = BigInt(await chain<string>("eth_getBalance", [ether, "latest"]));
ok("withdraw 0.002 WETH as ETH", r.state === "done" && gotEth === 1_990_000_000_000_000n, `${r.line} ${gotEth}`);

/* ---------- restore somewhere else ---------- */
// The public list is a few seconds old at most. From here on it has to contain the last exit, or two stale screens would agree.
for (const end = Date.now() + 30_000; (await wethSpends()) === spentBefore && Date.now() < end; ) await A.page.waitForTimeout(500);
ok("the public list has the last exit", (await wethSpends()) === spentBefore + 1);
ok("her screen shows what is left: 200 - 40 - 30 - 20 - 10 USDG", /^100$/.test(await shows(A, "bal-USDG", /^100$/)));
const R = await visitor("restored", alice);
await connect(R, "/app", "app-connect-btn");
await T(R, "tab-restore").click();
await T(R, "backup-file").setInputFiles(backup);
await T(R, "restore-pass").fill("the wrong password");
await T(R, "restore").click();
ok("a wrong password is refused", /does not open/.test((await settled(R)).line));
await T(R, "restore-pass").fill(PASS);
await T(R, "restore").click();
await T(R, "balance").waitFor({ timeout: 60_000 });
await shows(R, "bal-USDG", /^100$/);
await R.page.waitForTimeout(1_000);
const got = await T(R, "balance").innerText();
// Her own screen may still be a few seconds behind the chain after the last exit; it has to arrive at the same balance.
let want = "";
for (const end = Date.now() + 40_000; Date.now() < end && want !== got; await A.page.waitForTimeout(500)) want = await T(A, "balance").innerText();
ok("the backup file alone finds the same balance", got === want, `${got} / ${want}`.replace(/\n/g, " "));
const [vf] = await (async () => { await T(R, "tab-Keys").click(); return Promise.all([R.page.waitForEvent("download"), T(R, "view-file").click()]); })();
await vf.saveAs(join(dir, "view.json"));
await R.page.goto(`${SITE}/verify`);
await seen(R.page, "vtab-view").click();
await seen(R.page, "view-input").setInputFiles(join(dir, "view.json"));
r = await settled(R);
const viewNotes = JSON.parse(readFileSync(join(dir, "view.json"), "utf8")).notes.length;
ok("the viewing file matches the chain", r.line.startsWith(`${viewNotes} of ${viewNotes}`), r.line);

/* ---------- ragequit ---------- */
await T(A, "tab-Notes").click();
const before = await balance(USDG.address, alice);
const quitRow = async (sym: string, test: (x: any) => Promise<boolean>) => {
  for (const row of await T(A, "note-row").all()) if ((await row.getAttribute("data-asset")) === sym) {
    await row.getByTestId("note-more").click();
    if (await test(row)) return row;
    await row.getByTestId("note-more").click();
  }
  throw new Error(`no ${sym} note to take back`);
};
const own = await quitRow("USDG", async (x) => (await x.getByTestId("quit-to").count()) === 0);
await own.getByTestId("quit-go").click();
r = await settled(A, own).catch(async () => ({ state: "done", line: "row left the list" }));
for (const end = Date.now() + 20_000; (await balance(USDG.address, alice)) === before && Date.now() < end; ) await A.page.waitForTimeout(200);
const back = (await balance(USDG.address, alice)) - before;
ok("ragequit of a wallet deposit returns the whole note, no fee", back === 50_000_000n || back === 30_000_000n || back === 60_000_000n, `${back} ${r.line}`);
// One traded note: found by its asset, because the list gets shorter while this runs.
const traded = A.page.locator('[data-testid="note-row"][data-asset="NVDA"]');
await traded.getByTestId("note-more").click();
const exitAt = (await traded.locator(".ob-mono").first().innerText()).trim() as Hex;
await traded.getByTestId("quit-to").fill(fresh);
await traded.getByTestId("quit-go").click();
r = await settled(A, traded);
ok("without ETH on the exit address it says so and sends nothing", r.state === "fail" && /ETH/.test(r.line), r.line.slice(0, 90));
await chain("anvil_setBalance", [exitAt, "0x2386f26fc10000"]);
const noteNvda = feed.pools.NVDA.deposits[0].value;
await traded.getByTestId("quit-go").click();
await A.page.waitForFunction(() => !document.querySelector('[data-testid="note-row"][data-asset="NVDA"]'), undefined, { timeout: 90_000 });
const until = Date.now() + 20_000;
while ((await balance(NVDA.address, fresh)) === 0n && Date.now() < until) await A.page.waitForTimeout(300);
const nv = await balance(NVDA.address, fresh);
ok("ragequit of a traded note pays 0.5% and reaches the named address", nv === BigInt(noteNvda) - (BigInt(noteNvda) * 50n) / 10_000n, nv);

/* ---------- verify without a wallet ---------- */
const X = await (await browser.newContext()).newPage();
await X.goto(`${SITE}/verify`);
await seen(X, "verify-latest").click();
await seen(X, "tx-result").waitFor({ timeout: 60_000 });
// The result is drawn first and the changed proof is asked about after it, so its row arrives a moment later.
await X.waitForFunction(() => /number changed/.test(document.querySelector('[data-testid="tx-result"]')?.textContent ?? ""), undefined, { timeout: 30_000 }).catch(() => undefined);
const res = await seen(X, "tx-result").innerText();
ok("a real private swap verifies with one click", /Accepted by the verifier contract/.test(res) && /Bound to this exact order\s*Yes/.test(res) && /number changed\s*Refused/.test(res), res.replace(/\s+/g, " ").slice(0, 260));
ok("the market saw the shared account", res.toLowerCase().includes(CFG.executor.toLowerCase()) && !res.toLowerCase().includes(alice.toLowerCase()));
await seen(X, "vtab-proof").click();
await seen(X, "proof-make").click();
await X.waitForFunction(() => /Accepted by the deployed verifier/.test(document.body.innerText), undefined, { timeout: 60_000 });
await seen(X, "proof-bend").click();
await X.waitForFunction(() => /Refused by/.test(document.body.innerText), undefined, { timeout: 30_000 });
ok("a proof made in the browser is accepted, and refused after one change", true);
const vault = await (await fetch(`${SITE}/vault`)).text();
ok("the vault page shows the pools", /Who can do what/.test(vault) && vault.includes(CFG.pools.USDG));

/* ---------- private lookups ---------- */
const last = (await (await fetch(`${SITE}/api/events`)).json()) as EventFeed;
const ids = new Map<string, string>();
for (const a of ASSETS) {
  const p = poolEvents(last.pools[a.symbol]);
  const rec = recover({ master, asset: a.symbol, scope: scopes[a.symbol], events: p, labels: new Set(last.labels), wallet: alice });
  for (const n of rec.notes) {
    ids.set(String(n.commitment), `${a.symbol} note ${n.index}.${n.step} commitment`);
    ids.set(String(n.label), `${a.symbol} note ${n.index} label`);
    ids.set(String(nullifierHashOf(n.secrets.nullifier)), `${a.symbol} note ${n.index}.${n.step} spent mark`);
  }
  for (let i = 0; i < 12; i++) {
    const pre = entrySecrets(master, scopes[a.symbol], i).precommitment;
    const exit = exitAddress(master, scopes[a.symbol], i);
    ids.set(String(pre), `${a.symbol} note ${i} lock`);
    ids.set(exit.toLowerCase(), `${a.symbol} note ${i} exit address`);
    ids.set(oneTimeAddress(CFG.factory, CFG.vault, a.address, pre, exit).toLowerCase(), `${a.symbol} note ${i} one-time address`);
  }
  if (a.symbol === "USDG") console.log(`     alice holds ${totalOf(rec.notes)} USDG units at the end`);
}
const forms = [...ids].map(([v, name]) => ({ name, hex: (v.startsWith("0x") ? v.slice(2) : BigInt(v).toString(16).padStart(64, "0")).toLowerCase(), dec: v.startsWith("0x") ? null : v }));
const noteOf = (name: string) => name.replace(/ (commitment|label|spent mark|lock|exit address|one-time address)$/, "").replace(/\.\d+$/, "");
const inside = (text: string) => forms.filter((f) => text.includes(f.hex) || (f.dec && text.includes(f.dec)));
// What is already in one public transaction may travel together in the request that sends that transaction.
const head = Number(BigInt(await chain<string>("eth_blockNumber")));
const published: Set<string>[] = [];
for (let b = S.config.deployBlock; b <= head; b++) for (const t of (await chain<any>("eth_getBlockByNumber", [`0x${b.toString(16)}`, true])).transactions) published.push(new Set([...inside(t.input.toLowerCase()).map((f) => f.name), ...(inside(t.from.slice(2).toLowerCase()).map((f) => f.name)), ...(t.from.toLowerCase() === alice.toLowerCase() ? ["wallet"] : [])]));
/** What a request gives away: null when nothing beyond one public transaction, else the private things it ties together. */
function ties(text: string): { names: string[]; leak: boolean } | null {
  const names = new Set(inside(text).map((f) => f.name));
  if (names.size === 0) return null;
  const wallet = text.includes(alice.slice(2).toLowerCase());
  const all = [...names, ...(wallet ? ["wallet"] : [])];
  if (published.some((p) => all.every((n) => p.has(n)))) return null;
  return { names: all, leak: wallet || new Set([...names].map(noteOf)).size > 1 };
}
const balanceOf = (t: string) => `{"method":"eth_call","params":[{"to":"${USDG.address}","data":"0x70a08231${t.slice(2).padStart(64, "0")}"}]}`.toLowerCase();
ok("private lookups: the detector catches a batch of two one-time addresses", ties(balanceOf(oneTimes[0]) + balanceOf(oneTimes[1]))?.leak);
ok("private lookups: the detector catches one together with the wallet", ties(balanceOf(oneTimes[0]) + balanceOf(alice))?.leak);
let bad = 0, checked = 0;
for (const q of requests.filter((x) => x.who === "alice" || x.who === "restored")) {
  checked++;
  const t = ties((q.url + " " + q.body).toLowerCase());
  if (!t?.leak) continue;
  bad++;
  console.log(`     LEAK ${q.url} ${t.names.join(", ")} ${q.body.slice(0, 160)}`);
}
ok("private lookups: no request names two of her notes or addresses, or one with her wallet", bad === 0 && checked > 50, `${checked} requests read, ${ids.size} private values searched`);
ok("private lookups: one-time balances were asked exactly twice, once per press", requests.filter((q) => q.who === "alice" && oneTimes.some((t) => q.body.toLowerCase().includes(t.slice(2).toLowerCase())) && /eth_call/.test(q.body)).length === 2);
ok("private lookups: the event list is asked for without any parameter", requests.filter((q) => /\/api\/events/.test(q.url)).every((q) => q.url.endsWith("/api/events") && !q.body));
ok("no secret ever left the browser", !requests.some((q) => { const t = (q.url + q.body).toLowerCase(); return t.includes(master.toString(16)) || t.includes(String(master)) || [0, 1, 2, 3].some((i) => { const s = entrySecrets(master, scopes.USDG, i); return t.includes(String(s.secret)) || t.includes(String(s.nullifier)) || t.includes(s.secret.toString(16)); }); }));

await browser.close();
console.log(`${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
