import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { latLngToCell } from "h3-js";
import type { Chat, Me } from "@touch-grass/shared";
import { rules } from "../src/config.ts";
import { finishVerification, searchWords } from "../src/profiles.ts";
import { band } from "../src/search.ts";
import { park, settle, setUp } from "./helpers.ts";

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

async function named(settings: object = {}, name = newName()): Promise<Person> {
  const p = await t.join();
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

test("being searchable needs a verified name, a description, and a choice", async () => {
  const p = await t.join();
  const set = (body: object) => p.call("PUT", "/api/me/profile", { about: "", searchable: true, showDistance: false, ...body });
  assert.equal((await set({})).statusCode, 403);
  p.realName = newName();
  const me = (await p.post("/api/me/verify", { name: p.realName })).json<Me>();
  assert.ok(me.stage === "ready" && me.profile.state === "pending");
  assert.equal((await set({ about: "Hi" })).statusCode, 403, "asking isn't enough");
  await p.verify(p.realName);
  const other = await t.join();
  assert.deepEqual(await other.search(surname(p)), [], "off by default");
  assert.equal((await set({})).statusCode, 422, "too bare to tell apart");
  assert.equal((await set({ about: "Plays bass" })).statusCode, 200);
  assert.equal((await look(other, p))!.about, "Plays bass");
  assert.equal((await p.post("/api/me/verify", { name: "Someone Else" })).statusCode, 409);
});

test("asking to be found at signup takes effect once the name is approved", async () => {
  const [p, by] = [await t.join(), await t.join()];
  p.realName = newName();
  const ask = (body: object) => p.post("/api/me/verify", { name: p.realName, searchable: true, ...body });
  assert.equal((await ask({})).statusCode, 422, "too bare to tell apart");
  assert.equal((await ask({ about: "I'm @priya on insta" })).statusCode, 422);
  const me = (await ask({ about: "Plays bass" })).json<Me>();
  assert.ok(me.stage === "ready" && me.profile.state === "pending" && me.profile.willBeFindable);
  assert.equal(await look(by, p), undefined, "not before it's approved");
  await finishVerification(t.sql, p.accountId, false);
  assert.equal(await look(by, p), undefined, "not if it's declined");
  await ask({ about: "Plays bass" });
  await finishVerification(t.sql, p.accountId, true);
  assert.equal((await look(by, p))!.about, "Plays bass");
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

test("a search result says nothing about their username, and never includes you", async () => {
  const p = await named(findable);
  const by = await t.join();
  const result = await look(by, p);
  assert.deepEqual(Object.keys(result!).sort(), ["about", "chatId", "distance", "id", "name", "photo"]);
  assert.ok(!JSON.stringify(result).includes(p.username));
  assert.notEqual(result!.id, await by.find(p));
  assert.deepEqual(await p.search(surname(p)), []);
});

test("someone written to from search sees only a one-off username", async () => {
  const p = await named(findable);
  const by = await named();
  const id = await write(by, p);
  const theirs = await chat(p, id);
  assert.deepEqual([theirs.kind, theirs.state, theirs.person, theirs.youAre, theirs.youAreKnown], ["search", "request", null, p.realName, true]);
  assert.notEqual(theirs.username, by.username);
  assert.equal(await p.find({ username: theirs.username! }), undefined, "the one-off name isn't in the nearby list");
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

test("distance is hidden when few people are around either person", async () => {
  const open = await named({ searchable: true, showDistance: true });
  const desert = latLngToCell(23, 10, 8);
  const by = await t.join(desert);
  assert.equal((await look(by, open))!.distance, null);
  const near = await t.join();
  await open.nearby(desert);
  assert.equal((await look(near, open))!.distance, null);
});

test("distance bands", () => {
  const at = (km: number) => latLngToCell(51.5073 + km / 111, -0.1657, 8);
  assert.equal(band(park, park), "nearby");
  assert.equal(band(park, at(5)), "nearby");
  assert.equal(band(park, at(20)), "area");
  assert.equal(band(park, at(60)), "far");
  assert.equal(band(park, latLngToCell(-33.8, 151.2, 8)), "far");
});

test("revealing needs a verified name and an accepted chat", async () => {
  const [a, b] = [await named(), await t.join()];
  const id = await a.open(b);
  assert.equal(await act(a, id, "reveal"), 409);
  await accept(b, id);
  assert.equal(await act(b, id, "reveal"), 403);
});

test("a reveal shows the name to that person, in that chat, one way", async () => {
  const [a, b, c] = [await named(), await named(), await t.join()];
  const id = await nearbyChat(a, b);
  const elsewhere = await nearbyChat(a, c);
  const events = await b.live();
  a.knownTo.add(b);
  assert.equal(await act(a, id, "reveal"), 204);
  await settle();
  assert.deepEqual(events, [{ type: "chats" }]);
  const theirs = await chat(b, id);
  assert.deepEqual([theirs.person!.name, theirs.username, theirs.youAreKnown], [a.realName, a.username, false]);
  assert.deepEqual([(await chat(a, id)).youAreKnown, (await chat(a, id)).person], [true, null]);
  assert.equal((await chat(c, elsewhere)).person, null);
  assert.equal(await act(a, id, "reveal"), 204, "doing it twice changes nothing");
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

test("a swap shows neither name until it's accepted, then both", async () => {
  const [a, b] = [await named(), await named()];
  const id = await nearbyChat(a, b);
  assert.equal(await act(b, id, "swap"), 409);
  assert.equal(await act(a, id, "offer"), 204);
  assert.deepEqual([(await chat(a, id)).offer, (await chat(b, id)).offer], ["mine", "theirs"]);
  assert.deepEqual([(await chat(a, id)).person, (await chat(b, id)).person], [null, null]);
  a.knownTo.add(b);
  b.knownTo.add(a);
  assert.equal(await act(b, id, "swap"), 204);
  const [forA, forB] = [await chat(a, id), await chat(b, id)];
  assert.deepEqual([forA.person!.name, forB.person!.name, forA.offer, forB.offer], [b.realName, a.realName, null, null]);
});

test("a withdrawn offer can't be accepted or repeated", async () => {
  const [a, b] = [await named(), await named()];
  const id = await nearbyChat(a, b);
  await act(a, id, "offer");
  await a.call("DELETE", `/api/chats/${id}/offer`);
  assert.equal(await act(b, id, "swap"), 409);
  assert.deepEqual([(await chat(a, id)).person, (await chat(b, id)).person], [null, null]);
  assert.equal(await act(a, id, "offer"), 409);
  assert.equal((await chat(a, id)).canOffer, false);
});

// The attack: block one of someone's names and watch which other one disappears.

test("blocking a username doesn't make a real name vanish from search", async () => {
  const [p, by] = [await named({ searchable: true, showDistance: true }), await t.join()];
  const before = await look(by, p);
  await by.post(`/api/nearby/${await by.find(p)}/block`);
  assert.equal(await by.find(p), undefined);
  assert.deepEqual(await look(by, p), before);
  // But writing to them goes nowhere, and looks normal.
  const events = await p.live();
  const id = await write(by, p);
  assert.equal((await chat(by, id)).state, "sent");
  await settle();
  assert.deepEqual([events, await p.chats()], [[], []]);
});

test("blocking a real name doesn't make a username vanish from the list", async () => {
  const [p, by] = [await named(findable), await t.join()];
  await by.post(`/api/people/${(await look(by, p))!.id}/block`);
  assert.equal(await look(by, p), undefined);
  assert.ok(await by.find(p));
  const id = await by.open(p);
  assert.equal((await chat(by, id)).state, "sent");
  assert.deepEqual(await p.chats(), []);
  // The other way round, they get a chat of their own and don't stumble on the hidden one.
  const back = await p.open(by);
  assert.notEqual(back, id);
  assert.equal((await chat(p, back)).state, "sent");
  assert.equal((await by.chats()).length, 1);
});

test("blocking from a search chat doesn't change the nearby list for either person", async () => {
  const [p, by] = [await named(findable), await t.join()];
  const id = await write(by, p);
  await p.post(`/api/chats/${id}/block`);
  assert.ok(await by.find(p));
  assert.ok(await p.find(by));
  assert.equal(await look(by, p), undefined, "they can't find the person who blocked them by name");
});

test("a name created after a block never appears", async () => {
  const [p, by] = [await named(), await t.join()];
  await by.post(`/api/nearby/${await by.find(p)}/block`);
  await p.changeUsername();
  await t.sql`update identity.aliases set visible_from = now() where account_id = ${p.accountId}`;
  await p.nearby();
  await p.call("PUT", "/api/me/profile", { about: "Plays the tuba", searchable: true, showDistance: false });
  assert.equal(await by.find(p), undefined);
  assert.equal(await look(by, p), undefined);
});

test("after a reveal, a block hides both names", async () => {
  const [p, by] = [await named(findable), await t.join()];
  const id = await nearbyChat(p, by);
  p.knownTo.add(by);
  await act(p, id, "reveal");
  await by.post(`/api/chats/${id}/block`);
  assert.equal(await by.find(p), undefined);
  assert.equal(await look(by, p), undefined);
});

test("after a block, reveals and offers go nowhere, and look normal", async () => {
  const [a, b] = [await named(findable), await named(findable)];
  const [one, two] = [await nearbyChat(a, b), await nearbyChat(await named(), b)];
  assert.ok(two);
  await act(a, one, "offer");
  // b blocks a by real name, without knowing it's the same person.
  await b.post(`/api/people/${(await look(b, a))!.id}/block`);
  const before = await chat(b, one);
  assert.equal(await act(b, one, "swap"), 409, "or b would learn who a is");
  assert.equal(await act(a, one, "reveal"), 204);
  assert.equal((await chat(a, one)).youAreKnown, true);
  // To b, it looks exactly as if a had withdrawn the offer.
  assert.deepEqual(await chat(b, one), { ...before, offer: null, canOffer: true });
});

test("photos: only small JPEGs, shown to searchers", async () => {
  const [p, by] = [await named(findable), await t.join()];
  const put = (jpeg: string | null) => p.call("PUT", "/api/me/photo", { jpeg });
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(500)]);
  assert.equal((await put(Buffer.from("<svg onload=alert(1)>").toString("base64"))).statusCode, 422);
  assert.equal((await put(Buffer.concat([jpeg, Buffer.alloc(45_000)]).toString("base64"))).statusCode, 422);
  assert.equal((await put(jpeg.toString("base64"))).statusCode, 200);
  assert.equal((await look(by, p))!.photo, `data:image/jpeg;base64,${jpeg.toString("base64")}`);
  assert.equal((await put(null)).statusCode, 200);
  assert.equal((await (await t.join()).call("PUT", "/api/me/photo", { jpeg: jpeg.toString("base64") })).statusCode, 403);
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
