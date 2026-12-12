import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { TEST_ACCOUNTS } from "@touch-grass/shared";
import { setUp } from "./helpers.ts";

let t: Awaited<ReturnType<typeof setUp>>;
before(async () => { t = await setUp({ devTools: true }); });
after(() => t.tearDown());

async function as(index: number) {
  const p = t.newcomer();
  const res = await p.post("/api/dev/sign-in", { phone: TEST_ACCOUNTS[index]!.phone });
  assert.equal(res.statusCode, 204, res.body);
  p.cookie = String(res.headers["set-cookie"]).split(";")[0]!;
  return p;
}

test("test data can be loaded, and loaded again, without touching other people", async () => {
  const me = await t.join();
  assert.equal((await me.post("/api/dev/sign-in", { phone: TEST_ACCOUNTS[0].phone })).statusCode, 409, "nothing loaded yet");
  for (let i = 0; i < 2; i++) assert.equal((await me.post("/api/dev/test-data")).statusCode, 204);
  assert.equal((await me.me()).stage, "ready");
  const [{ count }] = await t.sql`select count(*)::int from identity.accounts` as unknown as [{ count: number }];
  assert.equal(count, 1 + 45 + 3);
});

test("Alice has one chat in each state", async () => {
  const alice = await as(0);
  const chats = await alice.chats();
  const look = (c: (typeof chats)[number]) => `${c.kind} ${c.state}${c.person ? " named" : ""}${c.offer ? ` offer:${c.offer}` : ""}${c.unread ? " unread" : ""}`;
  assert.deepEqual(chats.map(look).sort(), [
    "nearby open named", "nearby open offer:theirs", "nearby open unread", "nearby request unread", "nearby sent",
    "search open named", "search request unread",
  ]);
  const me = await alice.me();
  assert.ok(me.stage === "ready" && me.status && new Date(me.changeableAt) < new Date());
  assert.ok((await alice.nearby()).enough);
});

test("Ben can talk to Alice and be anonymous to everyone, and Chloe is waiting for a check", async () => {
  const ben = await as(1);
  assert.deepEqual((await ben.chats()).map((c) => [c.state, c.person]), [["open", null]]);
  assert.equal((await ben.search("moreau"))[0]!.distance, "nearby");
  const me = await (await as(2)).me();
  assert.ok(me.stage === "ready" && me.profile.state === "pending");
});

test("only the test accounts can be signed in to this way", async () => {
  const other = await t.join();
  assert.equal((await other.post("/api/dev/sign-in", { phone: other.phone })).statusCode, 422);
});
