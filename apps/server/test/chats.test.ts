import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { rules } from "../src/config.ts";
import { settle, setUp } from "./helpers.ts";

let t: Awaited<ReturnType<typeof setUp>>;
before(async () => {
  t = await setUp();
  await t.crowd(21);
});
after(async () => {
  await t.tearDown();
  assert.deepEqual(t.leaks(), []);
});

type Person = Awaited<ReturnType<typeof t.join>>;
const pair = async (): Promise<[Person, Person]> => [await t.join(), await t.join()];
const send = (p: Person, chat: string, text: string) => p.post(`/api/chats/${chat}/messages`, { text });
const accept = (p: Person, chat: string) => p.post(`/api/chats/${chat}/answer`, { answer: "accept" });
const texts = async (p: Person, chat: string) => (await p.get(`/api/chats/${chat}/messages`)).json().map((m: { text: string }) => m.text);

test("one opening message, then nothing until it's accepted", async () => {
  const [a, b] = await pair();
  const chat = await a.open(b, "Is the café open?");
  assert.equal((await send(a, chat, "Hello?")).statusCode, 409);
  assert.equal((await send(b, chat, "Yes")).statusCode, 409);
  assert.equal((await accept(a, chat)).statusCode, 403, "you can't accept your own request");
  assert.deepEqual((await b.chats()).map((c) => [c.username, c.state, c.unread]), [[a.username, "request", 1]]);

  await accept(b, chat);
  assert.equal((await send(b, chat, "Until six")).statusCode, 200);
  assert.deepEqual(await texts(a, chat), ["Is the café open?", "Until six"]);
  assert.deepEqual((await a.chats()).map((c) => [c.state, c.unread]), [["open", 1]]);
  await a.post(`/api/chats/${chat}/read`);
  assert.equal((await a.chats())[0]!.unread, 0);
});

test("writing to the same person twice returns the first chat", async () => {
  const [a, b] = await pair();
  const chat = await a.open(b, "One");
  assert.equal(await a.open(b, "Two"), chat);
  assert.equal(await b.open(a, "Three"), chat);
  assert.deepEqual(await texts(b, chat), ["One"]);
});

test("writing to someone you ignored brings their request back", async () => {
  const [a, b] = await pair();
  const chat = await a.open(b);
  await b.post(`/api/chats/${chat}/answer`, { answer: "ignore" });
  assert.equal(await a.open(b), chat);
  assert.deepEqual(await b.chats(), [], "the sender can't bring it back");
  assert.equal(await b.open(a), chat);
  assert.deepEqual((await b.chats()).map((c) => c.state), ["request"]);
});

test("opening messages can't carry contact details, but accepted chats can", async () => {
  const [a, b] = await pair();
  const id = await a.find(b);
  assert.equal((await a.post(`/api/nearby/${id}/chat`, { text: "I'm on www.example.com" })).statusCode, 422);
  const chat = await a.open(b);
  await accept(b, chat);
  assert.equal((await send(a, chat, "I'm on www.example.com")).statusCode, 200);
});

test("being ignored looks exactly like not being answered", async () => {
  const [a, b] = await pair();
  const chat = await a.open(b);
  const events = await a.live();
  const look = async () => [(await a.chats()), (await a.get(`/api/chats/${chat}/messages`)).json(), (await send(a, chat, "?")).json()];
  const before = await look();
  await b.post(`/api/chats/${chat}/answer`, { answer: "ignore" });
  await settle();
  assert.deepEqual(await look(), before);
  assert.deepEqual(events, []);
  assert.deepEqual(await b.chats(), []);
});

test("being blocked looks exactly like not being answered", async () => {
  const [a, b] = await pair();
  const chat = await a.open(b);
  await accept(b, chat);
  const events = await a.live();
  const before = await a.chats();
  await b.post(`/api/chats/${chat}/block`);
  await settle();
  assert.deepEqual(events, []);
  assert.deepEqual(await a.chats(), before);
  assert.equal((await send(a, chat, "Are you there?")).statusCode, 200);
  assert.deepEqual(await b.chats(), []);
  assert.equal((await b.get(`/api/chats/${chat}/messages`)).statusCode, 404);
  // And they leave each other's lists.
  assert.equal(await a.find(b), undefined);
  assert.equal(await b.find(a), undefined);
});

test("a block covers other usernames, without revealing that they belong together", async () => {
  const [a, b] = await pair();
  const first = await a.open(b, "From my first name");
  await accept(b, first);
  await a.changeUsername();
  await t.sql`update identity.aliases set visible_from = now() where account_id = ${a.accountId}`;
  await a.nearby();
  const second = await a.open(b, "From my second name");
  await accept(b, second);
  assert.notEqual(first, second);

  await b.post(`/api/chats/${first}/block`);
  const events = await b.live();
  assert.equal((await send(a, second, "Can you see this?")).statusCode, 200);
  await settle();
  assert.deepEqual(events, []);
  const [left] = await b.chats();
  assert.deepEqual([left!.id, left!.state, left!.unread, left!.lastText], [second, "open", 1, "From my second name"]);
  assert.deepEqual(await texts(b, second), ["From my second name"]);
  assert.equal((await send(b, second, "Hello?")).statusCode, 200);
  assert.ok(!(await texts(a, second)).includes("Hello?"));
});

test("a chat keeps the old username after a change, and after moving apart", async () => {
  const [a, b] = await pair();
  const old = a.username;
  const chat = await a.open(b);
  await accept(b, chat);
  await a.changeUsername();
  await t.sql`update nearby.presence set city = null where alias_id in (select id from identity.aliases where account_id = ${b.accountId})`;
  assert.equal((await send(a, chat, "Still here")).statusCode, 200);
  const [theirs] = await b.chats();
  assert.equal(theirs!.username, old);
  assert.ok(!JSON.stringify([theirs, await texts(b, chat)]).includes(a.username));
  assert.equal((await a.chats())[0]!.youAre, old);
});

test("you can only write to people in your list", async () => {
  const [a, b] = await pair();
  const id = await a.find(b);
  await t.sql`update identity.aliases set retired_at = now() where id = ${id!}`;
  assert.equal((await a.post(`/api/nearby/${id}/chat`, { text: "Hi" })).statusCode, 404);
});

test("outsiders can't read, write, answer, delete, block or report a chat", async () => {
  const [a, b] = await pair();
  const c = await t.join();
  const chat = await a.open(b);
  await accept(b, chat);
  for (const res of [
    await c.get(`/api/chats/${chat}/messages`), await send(c, chat, "Hi"), await accept(c, chat),
    await c.call("DELETE", `/api/chats/${chat}`), await c.post(`/api/chats/${chat}/block`),
    await c.post(`/api/chats/${chat}/report`, { reason: "spam" }), await c.post(`/api/chats/${chat}/read`),
  ]) assert.equal(res.statusCode, 404);
});

test("deleting removes the chat for both, but reports survive", async () => {
  const [a, b] = await pair();
  const chat = await a.open(b, "Something nasty");
  assert.equal((await a.call("DELETE", `/api/chats/${chat}`)).statusCode, 409, "or the sender could write a second opening message");
  await accept(b, chat);
  assert.equal((await b.post(`/api/chats/${chat}/report`, { reason: "harassment", note: "Please look" })).statusCode, 204);
  await a.call("DELETE", `/api/chats/${chat}`);
  assert.deepEqual([await a.chats(), await b.chats()], [[], []]);
  const [report] = await t.sql`select * from chat.reports where chat_id = ${chat}`;
  assert.equal(report!.evidence[0].text, "Something nasty");
  assert.equal(report!.evidence[0].from, "reported");
});

test("someone can be reported and blocked from the list", async () => {
  const [a, b] = await pair();
  await b.call("PUT", "/api/me/status", { text: "A rude status" });
  const id = await a.find(b);
  assert.equal((await a.post(`/api/nearby/${id}/report`, { reason: "other" })).statusCode, 204);
  const [report] = await t.sql`select evidence from chat.reports where reported_alias_id = ${id!}`;
  assert.equal(report!.evidence[0].status, "A rude status");
  assert.equal((await a.post(`/api/nearby/${id}/block`)).statusCode, 204);
  assert.equal(await a.find(b), undefined);
});

test("messages arrive live for both people", async () => {
  const [a, b] = await pair();
  const chat = await a.open(b);
  const [forA, forB] = [await a.live(), await b.live()];
  await accept(b, chat);
  await send(a, chat, "Live!");
  await settle();
  const mine = (events: typeof forA) => events.flatMap((e) => (e.type === "message" ? [[e.message.text, e.message.mine]] : []));
  assert.deepEqual(mine(forA), [["Live!", true]]);
  assert.deepEqual(mine(forB), [["Live!", false]]);
});

test("single-use live ticket authenticates websocket connections", async () => {
  const p = await t.join();
  const { ticket } = (await p.post("/api/live/ticket")).json<{ ticket: string }>();
  const socket = await t.app.injectWS(`/api/live?ticket=${encodeURIComponent(ticket)}`);
  socket.terminate();
  await assert.rejects(() => t.app.injectWS(`/api/live?ticket=${encodeURIComponent(ticket)}`));
});

test("new chats are limited per day", async () => {
  const a = await t.join();
  const list = await a.nearby();
  assert.ok(list.enough && list.people.length > rules.openingsPerDay);
  const results = [];
  for (const p of list.people.slice(0, rules.openingsPerDay + 1)) {
    results.push((await a.post(`/api/nearby/${p.id}/chat`, { text: "Hi" })).statusCode);
  }
  assert.equal(results.pop(), 429);
  assert.ok(results.every((s) => s === 200));
});

test("the chat schema never refers to accounts", async () => {
  const columns = await t.sql`select column_name from information_schema.columns where table_schema = 'chat'`;
  assert.ok(columns.length > 0 && columns.every((c) => !/account|phone|real_name/.test(c.column_name)));
  const ids = (await t.sql`select id from identity.accounts`).map((r) => r.id as string);
  for (const table of ["chats", "members", "messages", "reports"]) {
    const dump = JSON.stringify(await t.sql.unsafe(`select x::text from chat.${table} x`));
    assert.ok(ids.every((id) => !dump.includes(id)), table);
  }
});
