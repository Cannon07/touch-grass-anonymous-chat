import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { cellToLatLng, gridRing, latLngToCell } from "h3-js";
import { rules } from "../src/config.ts";
import { park, setUp } from "./helpers.ts";

let t: Awaited<ReturnType<typeof setUp>>;
before(async () => { t = await setUp(); });
after(async () => {
  await t.tearDown();
  assert.deepEqual(t.leaks(), []);
});

// Each test gets its own city, so that crowds don't mix.
let city = 0;
const newCity = () => latLngToCell(10 + city++ * 2, 20, 8);

test("below 20 people, the list says only that there aren't enough", async () => {
  const cell = newCity();
  const p = await t.join(cell);
  await t.crowd(19, cell);
  assert.deepEqual(await p.nearby(cell), { enough: false, needed: 20 });
  await t.crowd(1, cell);
  const list = await p.nearby(cell);
  assert.ok(list.enough && list.total === 20 && list.withinKm === 1);
});

test("the area widens until it finds enough people, up to 10 km", async () => {
  const cell = newCity();
  const p = await t.join(cell);
  await t.crowd(5, cell);
  await t.crowd(15, gridRing(cell, 6)[0]);
  const list = await p.nearby(cell);
  assert.ok(list.enough && list.withinKm === 6 && list.total === 20);

  const far = newCity();
  const q = await t.join(far);
  await t.crowd(20, gridRing(far, rules.maxRings + 1)[0]);
  assert.deepEqual(await q.nearby(far), { enough: false, needed: 20 });
});

test("entries carry nothing about distance, activity or location", async () => {
  const cell = newCity();
  const p = await t.join(cell);
  await t.crowd(20, cell);
  const list = await p.nearby(cell);
  assert.ok(list.enough);
  for (const person of list.people) assert.deepEqual(Object.keys(person).sort(), ["chatId", "id", "name", "status"]);
  assert.ok(!JSON.stringify(list).includes(cell));
});

test("you aren't in your own list, and inactive people drop out", async () => {
  const cell = newCity();
  const p = await t.join(cell);
  const q = await t.join(cell);
  await t.crowd(20, cell);
  assert.equal(await p.find(p, cell), undefined);
  assert.ok(await p.find(q, cell));
  await t.sql`update nearby.presence set last_active = now() - interval '31 minutes'
    where alias_id in (select id from identity.aliases where account_id = ${q.accountId})`;
  assert.equal(await p.find(q, cell), undefined);
});

test("only coarse cells are accepted, so precise locations can't be sent by mistake", async () => {
  const p = await t.join();
  const [lat, lng] = cellToLatLng(park);
  assert.equal((await p.post("/api/nearby", { cell: latLngToCell(lat, lng, 12) })).statusCode, 422);
  assert.equal((await p.post("/api/nearby", { cell: "nonsense" })).statusCode, 422);
});

test("jumping around the map stops working", async () => {
  const [a, b] = [newCity(), newCity()];
  const p = await t.join(a);
  await t.crowd(20, b);
  for (let i = 0; i < rules.movesPerHour / 2; i++) {
    await p.nearby(b);
    await p.nearby(a);
  }
  assert.deepEqual(await p.nearby(b), { enough: false, needed: 20 });
});

test("a new username appears after a delay, without the old status", async () => {
  const cell = newCity();
  const p = await t.join(cell);
  const q = await t.join(cell);
  await t.crowd(20, cell);
  await q.call("PUT", "/api/me/status", { text: "Reading by the lake" });
  const old = { username: q.username };
  assert.ok(await p.find(old, cell));
  const me = await q.changeUsername();
  assert.ok(me.stage === "ready" && me.status === null && me.visibleFrom !== null);
  await q.nearby(cell);
  assert.equal(await p.find(old, cell), undefined, "the old name is gone");
  assert.equal(await p.find(q, cell), undefined, "the new name isn't there yet");
  await t.sql`update identity.aliases set visible_from = now() where account_id = ${q.accountId} and retired_at is null`;
  assert.ok(await p.find(q, cell));
});

test("statuses are screened and expire", async () => {
  const cell = newCity();
  const p = await t.join(cell);
  const q = await t.join(cell);
  await t.crowd(20, cell);
  const set = (text: string) => q.call("PUT", "/api/me/status", { text });
  for (const bad of ["see mysite.com", "call 07700 900123", "I'm @quinn on there", "add my snapchat", "I will find you", "x".repeat(81)]) {
    assert.equal((await set(bad)).statusCode, 422, bad);
  }
  for (const fine of ["Anyone for a 5k run at 6:30?", "Coffee in 10 minutes. Join me"]) {
    assert.equal((await set(fine)).statusCode, 200, fine);
  }
  await set("Anyone for coffee?");
  const status = async () => {
    const list = await p.nearby(cell);
    return list.enough && list.people.find((x) => x.name === q.username)?.status;
  };
  assert.equal(await status(), "Anyone for coffee?");
  await t.sql`update nearby.presence set status_expires_at = now() where status is not null`;
  assert.equal(await status(), null);
});
