import { test } from "node:test";
import assert from "node:assert/strict";
import { snapshot } from "./snapshot";

const tick = () => new Promise((r) => setImmediate(r));
test("a stale answer is served at once and replaced behind it, an old one is waited for", async () => {
  let t = 0, n = 0, fail = false;
  const get = snapshot(async () => { if (fail) throw new Error("down"); return ++n; }, 10, 100, () => t);
  assert.deepEqual(await Promise.all([get(), get()]), [1, 1]);
  t = 9;
  assert.equal(await get(), 1);
  t = 50;
  assert.equal(await get(), 1);
  await tick();
  assert.equal(await get(), 2);
  fail = true;
  t = 100;
  assert.equal(await get(), 2);
  await tick();
  t = 151;
  await assert.rejects(get(), /down/);
});
