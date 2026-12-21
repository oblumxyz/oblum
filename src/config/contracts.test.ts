import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ASSETS } from "@/config/assets";
import creation from "@/lib/contracts/creation.json";
import { deployPlan } from "@/lib/deployPlan";
import { DEPLOYED, NO_PUBLISHER, PUBLISHER_LIVE, assertOpen, closedReason, contractsLive, depositsOpen } from "./contracts";

const src = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("the addresses are what the deploy plan gives for the deploying account", () => {
  const r = { owner: "0xcd20ffa8140a6d26ffe6158c4930a9525c9ac40e", publisher: "0xdCD7A654bcEc3D8DC680A548F96686c60673c4fB", insurance: "0xfB8D990abe14ab66686B2d2BF79fDCdDb127cC84", treasury: "0x43018D542414142990aBb1efa0Ed70D140C89240" } as const;
  const { addresses } = deployPlan(creation, "0x49e6f19c57D759ec935370daa9625021d664927A", 0, r);
  const { deployBlock, ...at } = DEPLOYED;
  assert.deepEqual(at, addresses);
  assert.ok(deployBlock > 0);
  assert.equal(Object.keys(at.pools).length, ASSETS.length);
});

test("deposits and trades follow the publisher flag, with the reason in words", () => {
  assert.ok(contractsLive());
  assert.equal(depositsOpen(), PUBLISHER_LIVE);
  if (PUBLISHER_LIVE) assert.doesNotThrow(assertOpen);
  else {
    assert.equal(closedReason(), NO_PUBLISHER);
    assert.throws(assertOpen, { message: NO_PUBLISHER });
  }
});

test("every action that takes funds in is locked inside the action, and no way out is", () => {
  const body = (text: string, name: string) => {
    const at = text.indexOf(`const ${name} = () =>`);
    assert.ok(at > 0, name);
    return text.slice(at, text.indexOf("\n    });", at));
  };
  const deposit = src("components/app/Deposit.tsx");
  for (const f of ["fromWallet", "makeAddress", "collect"]) assert.match(body(deposit, f), /assertOpen\(\)/, f);
  for (const f of ["look", "rescue"]) assert.doesNotMatch(body(deposit, f), /assertOpen|depositsOpen/, f);
  const [trade, leave] = src("components/app/Trade.tsx").split("export function Leave()");
  assert.match(body(trade, "go"), /assertOpen\(\)/);
  assert.doesNotMatch(leave, /assertOpen|depositsOpen|<Closed/);
  assert.doesNotMatch(src("components/app/NotesList.tsx"), /assertOpen|depositsOpen|closedReason/);
});
