import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { rules } from "../src/config.ts";
import { setUp } from "./helpers.ts";

let t: Awaited<ReturnType<typeof setUp>>;
before(async () => { t = await setUp(); });
after(async () => {
  await t.tearDown();
  assert.deepEqual(t.leaks(), []);
});

// Each test gets its own city, so that crowds don't mix.
let cityCount = 0;
const newCity = () => `City${String.fromCharCode(65 + (cityCount++ % 26))}${cityCount}`;

test("city proximity prefers same city and falls back to other cities when local city is empty", async () => {
  const [cityA, cityB] = [newCity(), newCity()];
  const p = await t.join(cityA);
  const q = await t.join(cityB);
  const fallback = await p.nearby();
  assert.ok(fallback.enough && fallback.scope === "anywhere" && fallback.people.some((x) => x.name === q.username));
  const localUser = await t.join(cityA);
  const localList = await p.nearby();
  assert.ok(localList.enough && localList.scope === "city" && localList.city === cityA);
  assert.ok(localList.people.some((x) => x.name === localUser.username));
  assert.ok(!localList.people.some((x) => x.name === q.username));
});

test("shows up to 20 people as a mixture of most active and randomized", async () => {
  const city = newCity();
  const p = await t.join(city);
  await t.crowd(25, city);
  const list = await p.nearby();
  assert.ok(list.enough && list.total === 25 && list.people.length === 20);
});

test("entries carry nothing about distance, activity or location", async () => {
  const city = newCity();
  const p = await t.join(city);
  await t.crowd(2, city);
  const list = await p.nearby();
  assert.ok(list.enough);
  for (const person of list.people) assert.deepEqual(Object.keys(person).sort(), ["chatId", "id", "name", "status"]);
  assert.ok(!JSON.stringify(list.people).includes(city));
});

test("you aren't in your own list, and users remain visible even after 30 minutes", async () => {
  const city = newCity();
  const p = await t.join(city);
  const q = await t.join(city);
  assert.equal(await p.find(p), undefined);
  assert.ok(await p.find(q));
  await t.sql`update nearby.presence set last_active = now() - interval '2 days'
    where alias_id in (select id from identity.aliases where account_id = ${q.accountId})`;
  assert.ok(await p.find(q));
});

test("invalid city names are rejected, and changing city is rate-limited", async () => {
  const [a, b] = [newCity(), newCity()];
  const p = await t.join(a);
  assert.equal((await p.call("PUT", "/api/me/city", { city: "123" })).statusCode, 422);
  for (let i = 0; i < rules.movesPerHour / 2; i++) {
    assert.equal((await p.call("PUT", "/api/me/city", { city: b })).statusCode, 200);
    assert.equal((await p.call("PUT", "/api/me/city", { city: a })).statusCode, 200);
  }
  assert.equal((await p.call("PUT", "/api/me/city", { city: b })).statusCode, 429);
});

test("a new username appears after a delay, without the old status", async () => {
  const city = newCity();
  const p = await t.join(city);
  const q = await t.join(city);
  await q.call("PUT", "/api/me/status", { text: "Reading by the lake" });
  const old = { username: q.username };
  assert.ok(await p.find(old));
  const me = await q.changeUsername();
  assert.ok(me.stage === "ready" && me.status === null && me.visibleFrom !== null);
  await q.nearby();
  assert.equal(await p.find(old), undefined, "the old name is gone");
  assert.equal(await p.find(q), undefined, "the new name isn't there yet");
  await t.sql`update identity.aliases set visible_from = now() where account_id = ${q.accountId} and retired_at is null`;
  assert.ok(await p.find(q));
});

test("statuses are screened and expire", async () => {
  const city = newCity();
  const p = await t.join(city);
  const q = await t.join(city);
  const set = (text: string) => q.call("PUT", "/api/me/status", { text });
  for (const bad of ["see mysite.com", "call 07700 900123", "I'm @quinn on there", "add my snapchat", "I will find you", "x".repeat(81)]) {
    assert.equal((await set(bad)).statusCode, 422, bad);
  }
  for (const fine of ["Anyone for a 5k run at 6:30?", "Coffee in 10 minutes. Join me"]) {
    assert.equal((await set(fine)).statusCode, 200, fine);
  }
  await set("Anyone for coffee?");
  const status = async () => {
    const list = await p.nearby();
    return list.enough && list.people.find((x) => x.name === q.username)?.status;
  };
  assert.equal(await status(), "Anyone for coffee?");
  await t.sql`update nearby.presence set status_expires_at = now() where status is not null`;
  assert.equal(await status(), null);
});
