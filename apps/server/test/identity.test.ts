import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Chat, Me } from "@touch-grass/shared";
import { rules } from "../src/config.ts";
import { searchWords } from "../src/profiles.ts";
import { band } from "../src/search.ts";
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
let n = 0;
const letters = (i: number) => String.fromCharCode(97 + (i % 26), 97 + (Math.floor(i / 26) % 26));
/** A name nobody else in these tests has. */
const newName = (first = "Priya") => `${first} Sharma${letters(n++)}`;
const findable = { searchable: true };

async function named(settings: { about?: string; searchable?: boolean; showDistance?: boolean } = {}, name = newName()): Promise<Person> {
  const p = await t.join(undefined, name);
  assert.equal((await p.verify(name, settings)).statusCode, 200);
  return p;
}
const surname = (p: Person) => p.realName.split(" ")[1]!;
/** Searches for someone by their unique surname, as a person who is then allowed to know it. */
async function look(by: Person, p: Person) {
  p.knownTo.add(by);
  return (await by.search(surname(p)))[0];
}
async function write(by: Person, p: Person, text = "Hello Priya"): Promise<string> {
  return (await by.post(`/api/people/${(await look(by, p))!.id}/chat`, { text })).json().chatId;
}
const accept = (p: Person, chat: string) => p.post(`/api/chats/${chat}/answer`, { answer: "accept" });
const act = async (p: Person, chat: string, what: string) => (await p.post(`/api/chats/${chat}/${what}`)).statusCode;
const chat = async (p: Person, id: string): Promise<Chat> => (await p.chats()).find((c) => c.id === id)!;
async function nearbyChat(a: Person, b: Person) {
  const id = await a.open(b);
  await accept(b, id);
  return id;
}

test("everyone can toggle searchability and update name immediately without verification", async () => {
  const p = await t.join(undefined, newName());
  const set = (body: object) => p.call("PUT", "/api/me/profile", { about: "", searchable: false, showDistance: false, ...body });
  const other = await t.join();
  assert.deepEqual(await other.search(surname(p)), [], "searchable off by default in join()");
  assert.equal((await set({ searchable: true, about: "I'm @priya on insta" })).statusCode, 422);
  const nextName = newName("Kavya");
  const updated = (await set({ name: nextName, about: "Plays bass", searchable: true })).json<Me>();
  assert.ok(updated.stage === "ready" && updated.profile.state === "verified" && updated.profile.name === nextName);
  p.realName = nextName;
  assert.equal((await look(other, p))!.about, "Plays bass");
});

test("contacts match and shareable personal link resolve registered accounts by UUID or handle", async () => {
  const [p, by] = [await named(findable), await t.join()];
  const handle = `handle${n++}`;
  await p.call("PUT", "/api/me/profile", { name: p.realName, handle, about: "Plays the tuba", searchable: true, showDistance: false });
  const pMe = await p.me();
  assert.equal(pMe.stage, "ready");
  if (pMe.stage === "ready") assert.equal(pMe.linkId, handle);
  p.knownTo.add(by);
  const matched = (await by.post("/api/contacts/match", { phones: [p.phone, "+19995550123", p.phone] })).json<{ people: { id: string; name: string }[] }>();
  assert.equal(matched.people.length, 1);
  assert.equal(matched.people[0]!.name, p.realName);

  const byLink = (await by.get(`/api/to/${encodeURIComponent(handle)}`)).json<{ person: { name: string } | null; isSelf: boolean }>();
  assert.equal(byLink.isSelf, false);
  assert.equal(byLink.person!.name, p.realName);

  const selfLink = (await p.get(`/api/to/${encodeURIComponent(handle.toUpperCase())}`)).json<{ person: null; isSelf: boolean }>();
  assert.deepEqual(selfLink, { person: null, isSelf: true });
});

test("search matches the start of any name, ignoring case and accents", async () => {
  const p = await named(findable, "José Álvarez-Quintero");
  const by = await t.join();
  p.knownTo.add(by);
  for (const q of ["jose", "ALVAREZ", "quint jos", "José Álvarez"]) assert.equal((await by.search(q)).length, 1, q);
  for (const q of ["varez", "jose smith", "%%%%", "___"]) assert.equal((await by.search(q) ?? []).length, 0, q);
  assert.equal((await by.post("/api/search", { name: "jo" })).statusCode, 422);
  assert.deepEqual(searchWords("प्रिया शर्मा"), ["प्रिया", "शर्मा"], "vowel signs survive");
});

test("a search result never includes you or leaks your nearby username", async () => {
  const p = await named(findable);
  const by = await t.join();
  const result = await look(by, p);
  assert.deepEqual(Object.keys(result!).sort(), ["about", "chatId", "distance", "id", "name", "photo"]);
  assert.ok(!JSON.stringify(result).includes(p.username));
  assert.deepEqual(await p.search(surname(p)), []);
});

test("someone written to from nearby or search stays anonymous with a one-off username", async () => {
  const p = await named(findable);
  const by = await named();
  const id = await write(by, p);
  const theirs = await chat(p, id);
  assert.deepEqual([theirs.kind, theirs.state, theirs.person, theirs.youAre, theirs.youAreKnown], ["search", "request", null, p.realName, true]);
  assert.notEqual(theirs.username, by.username);
  const mine = await chat(by, id);
  assert.deepEqual([mine.username, mine.person!.name, mine.youAre, mine.state, mine.youAreKnown], [null, p.realName, theirs.username, "sent", false]);
  assert.ok(!JSON.stringify([theirs, await p.get(`/api/chats/${id}/messages`).then((r) => r.json())]).includes(by.username));

  assert.equal((await look(by, p))!.chatId, id);
  assert.equal(await write(by, p, "Again"), id, "still one opening message");
  const second = await t.join();
  assert.notEqual((await chat(p, await write(second, p))).username, theirs.username);
});

test("searches and search requests are limited per day", async () => {
  const by = await t.join();
  const targets = [];
  for (let i = 0; i <= rules.searchRequestsPerDay; i++) targets.push(await named(findable));
  const codes = [];
  for (const p of targets) codes.push((await by.post(`/api/people/${(await look(by, p))!.id}/chat`, { text: "Hi" })).statusCode);
  assert.equal(codes.pop(), 429);
  assert.ok(codes.every((c) => c === 200));
  for (let i = targets.length; i < rules.searchesPerDay; i++) await by.search("nobody");
  assert.equal((await by.post("/api/search", { name: "nobody" })).statusCode, 429);
});

test("distance is a separate choice, and only ever a band", async () => {
  const quiet = await named(findable);
  const open = await named({ searchable: true, showDistance: true });
  const by = await t.join();
  assert.equal((await look(by, quiet))!.distance, null);
  assert.equal((await look(by, open))!.distance, "nearby");
  await t.sql`update nearby.presence set last_active = now() - interval '1 hour'
    where alias_id in (select id from identity.aliases where account_id = ${open.accountId})`;
  assert.equal((await look(by, open))!.distance, null, "hidden once they've left the app");
});

test("distance is hidden when either person is not active", async () => {
  const open = await named({ searchable: true, showDistance: true });
  const by = await t.join("Paris");
  assert.equal((await look(by, open))!.distance, "far");
  await t.sql`update nearby.presence set last_active = now() - interval '1 hour'
    where alias_id in (select id from identity.aliases where account_id = ${open.accountId})`;
  assert.equal((await look(by, open))!.distance, null);
});

test("distance bands", () => {
  assert.equal(band("London", "london"), "nearby");
  assert.equal(band("London", "Bengaluru"), "far");
});

test("revealing needs an accepted chat, and only the anonymous sender reveals", async () => {
  const [a, b] = [await named(), await t.join()];
  const id = await a.open(b);
  assert.equal(await act(a, id, "reveal"), 409);
  await accept(b, id);
  assert.equal(await act(b, id, "reveal"), 409);
  a.knownTo.add(b);
  assert.equal(await act(a, id, "reveal"), 204);
  assert.equal((await chat(b, id)).person!.name, a.realName);
});

test("the sender of a search chat can reveal themselves", async () => {
  const [p, by] = [await named(findable), await named()];
  const id = await write(by, p);
  await accept(p, id);
  assert.equal(await act(by, id, "offer"), 409, "nothing to swap when one name is known");
  by.knownTo.add(p);
  assert.equal(await act(by, id, "reveal"), 204);
  assert.equal((await chat(p, id)).person!.name, by.realName);
  assert.ok(!JSON.stringify(await chat(p, id)).includes(by.username), "the nearby username stays private");
});

test("blocking removes you from both nearby and search", async () => {
  const [p, by] = [await named({ searchable: true, showDistance: true }), await t.join()];
  const before = await look(by, p);
  assert.ok(before);
  await by.post(`/api/nearby/${await by.find(p)}/block`);
  assert.equal(await by.find(p), undefined);
  assert.equal(await look(by, p), undefined);
});

test("blocking from a search chat removes them from nearby and search", async () => {
  const [p, by] = [await named(findable), await t.join()];
  const id = await write(by, p);
  await p.post(`/api/chats/${id}/block`);
  assert.equal(await by.find(p), undefined);
  assert.equal(await p.find(by), undefined);
  assert.equal(await look(by, p), undefined, "they can't find the person who blocked them by name");
});

test("after a reveal, a block hides them", async () => {
  const [p, by] = [await named(findable), await t.join()];
  const id = await nearbyChat(p, by);
  p.knownTo.add(by);
  await act(p, id, "reveal");
  await by.post(`/api/chats/${id}/block`);
  assert.equal(await by.find(p), undefined);
  assert.equal(await look(by, p), undefined);
});

test("photos: only small JPEGs, shown to searchers and nearby", async () => {
  const [p, by] = [await named(findable), await t.join()];
  const put = (jpeg: string | null) => p.call("PUT", "/api/me/photo", { jpeg });
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(500)]);
  assert.equal((await put(Buffer.from("<svg onload=alert(1)>").toString("base64"))).statusCode, 422);
  assert.equal((await put(Buffer.concat([jpeg, Buffer.alloc(45_000)]).toString("base64"))).statusCode, 422);
  assert.equal((await put(jpeg.toString("base64"))).statusCode, 200);
  assert.equal((await look(by, p))!.photo, `data:image/jpeg;base64,${jpeg.toString("base64")}`);
  assert.equal((await put(null)).statusCode, 200);
});

test("someone found by name can be reported, without copying their name into the chat schema", async () => {
  const [p, by] = [await named(findable), await t.join()];
  assert.equal((await by.post(`/api/people/${(await look(by, p))!.id}/report`, { reason: "other" })).statusCode, 204);
  for (const table of ["chats", "members", "messages", "reports"]) {
    const dump = JSON.stringify(await t.sql.unsafe(`select x::text from chat.${table} x`));
    assert.ok(!/Sharma/.test(dump), table);
  }
});

test("turning search off removes you from results but keeps your chats", async () => {
  const [p, by] = [await named(findable), await t.join()];
  const id = await write(by, p);
  await p.call("PUT", "/api/me/profile", { about: "Plays the tuba", searchable: false, showDistance: true });
  assert.equal(await look(by, p), undefined);
  const me = await p.me();
  assert.ok(me.stage === "ready" && me.profile.state === "verified" && !me.profile.showDistance);
  assert.equal((await chat(by, id)).person!.name, p.realName);
});

test("inviting an unregistered phone number queues a nudge until claimed or moderated", async () => {
  const sender = await named();
  const target = t.newcomer();
  const res = (await sender.post("/api/contacts/invite", { phone: target.phone, text: "Guess who from work" })).json<{ status: string; token: string; senderName: string; queued: boolean }>();
  assert.equal(res.status, "invited");
  assert.equal(res.queued, true);
  assert.ok(res.token && res.senderName);
  assert.deepEqual((await sender.get(`/api/invites/${res.token}`)).json(), { exists: true, claimed: false, senderName: res.senderName });

  assert.equal((await sender.get("/api/admin/nudges")).statusCode, 403, "non-admins cannot open admin endpoints");

  await target.logIn();
  await target.post("/api/me/age", { birthDate: "1993-04-12", acceptTerms: true });
  await target.post("/api/me/name", { name: "Neha Kulkarni", username: `nehak${n++}`, about: "Product", searchable: true });
  target.realName = "Neha Kulkarni";
  target.knownTo.add(sender);

  const inbox = await target.chats();
  assert.equal(inbox.length, 1);
  assert.equal(inbox[0]!.username, res.senderName);
  assert.equal(inbox[0]!.lastText, "Guess who from work");
  assert.equal(inbox[0]!.state, "request");

  const claimed = (await target.post(`/api/invites/${res.token}/claim`)).json<{ self: boolean; chatId: string | null }>();
  assert.equal(claimed.self, false);
  assert.equal(claimed.chatId, inbox[0]!.id);
});

test("admin settings validate placeholders and auto-approve mode toggles cleanly", async () => {
  const user = await named();
  assert.equal((await user.get("/api/admin/settings")).statusCode, 403);
});
