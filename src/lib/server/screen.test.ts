import { test } from "node:test";
import assert from "node:assert/strict";
import { codeIsContract, screen, type Deposit, type Known, type Transfer } from "./screen";

const a = (n: number) => `0x${n.toString(16).padStart(40, "0")}`;
const [USER, BAD, ONE, ROUTER, VAULT, EXIT] = [1, 2, 3, 4, 5, 6].map(a);
const dep = (o: Partial<Deposit> = {}): Deposit => ({ label: "7", payer: USER, exit: EXIT, amount: 100n, block: 50, log: 5, ...o });
const t = (from: string, amount: bigint, block = 40, log = 1): Transfer => ({ from, amount, block, log });
const known = (into: Transfer[] = [], o: Partial<Known> = {}): Known => ({
  blocked: new Set([BAD]), reviewed: new Set(), oneTime: new Set([ONE]), vault: VAULT,
  isContract: async (x) => [ONE, ROUTER, VAULT].includes(x), into: async () => into, ...o,
});
const act = async (d: Deposit, k: Known) => (await screen(d, k)).act;

test("a plain wallet passes, a blocked one does not", async () => {
  assert.equal(await act(dep(), known()), "add");
  assert.equal(await act(dep({ payer: BAD }), known()), "skip");
  assert.equal(await act(dep({ payer: BAD.toUpperCase().replace("0X", "0x") }), known()), "skip");
});
test("a blocked address cannot hide behind a one-time address", async () => {
  assert.equal(await act(dep({ payer: ONE }), known([t(BAD, 100n)])), "skip");
  assert.equal(await act(dep({ payer: ONE }), known([t(USER, 99n), t(BAD, 1n)])), "skip");
  assert.equal(await act(dep({ payer: ONE }), known([t(USER, 100n), t(BAD, 1n, 50, 4)])), "skip");
  assert.equal(await act(dep({ payer: ONE }), known([t(USER, 100n)])), "add");
});
test("money sent after the note was made is not part of it", async () => {
  assert.equal(await act(dep({ payer: ONE }), known([t(USER, 100n), t(BAD, 9n, 50, 6), t(BAD, 9n, 51, 0)])), "add");
});
test("a missing transfer, a contract in between and a look-alike wait for a person", async () => {
  assert.equal(await act(dep({ payer: ONE }), known([t(USER, 60n)])), "hold");
  assert.equal(await act(dep({ payer: ONE }), known([t(USER, 60n), t(ROUTER, 40n)])), "hold");
  assert.equal(await act(dep({ payer: ONE }), known([t(a(0), 100n)])), "hold");
  assert.equal(await act(dep({ payer: ROUTER }), known()), "hold");
  assert.equal(await act(dep({ payer: ONE }), known([t(USER, 100n)], { oneTime: new Set() })), "hold");
});
test("money from an earlier private exit is fine", async () => {
  assert.equal(await act(dep({ payer: ONE }), known([t(VAULT, 100n)])), "add");
});
test("a review by hand lifts a hold and never a block", async () => {
  const reviewed = new Set(["7"]);
  assert.equal(await act(dep({ payer: ROUTER }), known([], { reviewed })), "add");
  assert.equal(await act(dep({ payer: ONE }), known([t(BAD, 100n)], { reviewed })), "skip");
});
test("a wallet with borrowed code is still a wallet", () => {
  assert.equal(codeIsContract("0x"), false);
  assert.equal(codeIsContract(`0xef0100${"ab".repeat(20)}`), false);
  assert.equal(codeIsContract("0x6001"), true);
});
