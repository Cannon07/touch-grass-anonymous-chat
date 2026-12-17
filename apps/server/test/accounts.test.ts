import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { adultOn } from "../src/accounts.ts";
import { setUp } from "./helpers.ts";

let t: Awaited<ReturnType<typeof setUp>>;
before(async () => { t = await setUp(); });
after(async () => {
  await t.tearDown();
  assert.deepEqual(t.leaks(), []);
});

test("signing up: code, age, name + unique username -> ready with silent city and handle link", async () => {
  const p = t.newcomer();
  assert.equal((await p.get("/api/me")).statusCode, 401);
  await p.logIn();
  assert.equal((await p.me()).stage, "age");
  assert.equal((await p.post("/api/me/name", { name: "Maya Patel", username: "mayapatel" })).statusCode, 403);
  const me = (await p.post("/api/me/age", { birthDate: "1990-05-17", acceptTerms: true })).json();
  assert.equal(me.stage, "name");
  assert.deepEqual((await p.get("/api/handles/check?handle=mayapatel")).json(), { available: true, handle: "mayapatel" });
  const ready = (await p.post("/api/me/name", { name: "Maya Patel", username: "MayaPatel", about: "Filter coffee fan", searchable: true, city: "Bengaluru" })).json();
  assert.equal(ready.stage, "ready");
  assert.equal(ready.city, "Bengaluru");
  assert.equal(ready.linkId, "mayapatel");
  assert.equal(ready.profile.state, "verified");
  assert.equal(ready.profile.name, "Maya Patel");
  assert.equal(ready.profile.handle, "mayapatel");
  assert.equal(ready.profile.about, "Filter coffee fan");
  assert.equal(ready.profile.searchable, true);

  const second = t.newcomer();
  await second.logIn();
  await second.post("/api/me/age", { birthDate: "1992-01-01", acceptTerms: true });
  assert.equal((await second.get("/api/handles/check?handle=mayapatel")).json().available, false);
  assert.equal((await second.post("/api/me/name", { name: "Maya Two", username: "mayapatel" })).statusCode, 409);
});

test("the phone number isn't stored", async () => {
  const p = await t.join();
  for (const table of ["identity.accounts", "identity.login_codes"]) {
    const rows = await t.sql.unsafe(`select x::text as row from ${table} x`);
    assert.ok(rows.length > 0 && rows.every((r) => !r.row.includes(p.phone.slice(1))));
  }
});

test("a login code stops working after five wrong guesses", async () => {
  const p = t.newcomer();
  await p.post("/api/login/code", { phone: p.phone });
  const wrong = p.code() === "000000" ? "000001" : "000000";
  for (let i = 0; i < 5; i++) assert.equal((await p.post("/api/login/verify", { phone: p.phone, code: wrong })).statusCode, 401);
  assert.equal((await p.post("/api/login/verify", { phone: p.phone, code: p.code() })).statusCode, 401);
});

test("asking for a code doesn't sign anyone in", async () => {
  const p = t.newcomer();
  const res = await p.post("/api/login/code", { phone: p.phone });
  assert.deepEqual(res.json(), { signedIn: false });
  assert.equal(res.headers["set-cookie"], undefined);
});

test("a login code works once", async () => {
  const p = t.newcomer();
  await p.logIn();
  assert.equal((await p.post("/api/login/verify", { phone: p.phone, code: p.code() })).statusCode, 401);
});

test("codes are limited per number", async () => {
  const p = t.newcomer();
  for (let i = 0; i < 5; i++) assert.equal((await p.post("/api/login/code", { phone: p.phone })).statusCode, 200);
  assert.equal((await p.post("/api/login/code", { phone: p.phone })).statusCode, 429);
});

test("under-18s are refused and can't retry with another date", async () => {
  const p = t.newcomer();
  await p.logIn();
  const young = `${new Date().getUTCFullYear() - 15}-01-01`;
  assert.equal((await p.post("/api/me/age", { birthDate: young, acceptTerms: true })).json().stage, "refused");
  assert.equal((await p.post("/api/me/age", { birthDate: "1990-01-01", acceptTerms: true })).json().stage, "refused");
  await p.logIn();
  assert.equal((await p.me()).stage, "refused");
});

test("18th birthdays", () => {
  assert.equal(adultOn("2008-12-12"), "2026-12-12");
  assert.equal(adultOn("2008-02-29"), "2026-03-01");
});

test("impossible birth dates are rejected", async () => {
  const p = t.newcomer();
  await p.logIn();
  for (const birthDate of ["2000-02-31", "1850-01-01", "2999-01-01", "nope"]) {
    assert.equal((await p.post("/api/me/age", { birthDate, acceptTerms: true })).statusCode, 422, birthDate);
  }
});

test("device token keeps the device signed in even if cookies are cleared, until sign out", async () => {
  const p = t.newcomer();
  await p.post("/api/login/code", { phone: p.phone });
  const res = await p.post("/api/login/verify", { phone: p.phone, code: p.code() });
  assert.equal(res.statusCode, 200);
  const { deviceToken } = res.json<{ deviceToken: string }>();
  assert.ok(deviceToken);
  const viaBearer = await t.app.inject({ method: "GET", url: "/api/me", headers: { authorization: `Bearer ${deviceToken}` } });
  assert.equal(viaBearer.statusCode, 200);
  assert.ok(String(viaBearer.headers["set-cookie"]).includes("tg_session="));
  assert.equal((await t.app.inject({ method: "POST", url: "/api/logout", headers: { authorization: `Bearer ${deviceToken}` } })).statusCode, 204);
  assert.equal((await t.app.inject({ method: "GET", url: "/api/me", headers: { authorization: `Bearer ${deviceToken}` } })).statusCode, 401);
});

test("signing out ends the session", async () => {
  const p = await t.join();
  assert.equal((await p.post("/api/logout")).statusCode, 204);
  assert.equal((await p.get("/api/me")).statusCode, 401);
});

test("other sites can't act for the user", async () => {
  const p = await t.join();
  const res = await t.app.inject({ method: "POST", url: "/api/logout", headers: { cookie: p.cookie, origin: "https://evil.example" } });
  assert.equal(res.statusCode, 403);
  assert.equal((await p.get("/api/me")).statusCode, 200);
});

test("developer tools are absent unless turned on", async () => {
  const p = await t.join();
  assert.equal((await p.get("/api/dev/code")).statusCode, 404);
});

test("deleting an account removes the account, its chats and its session", async () => {
  await t.crowd();
  const a = await t.join();
  const b = await t.join();
  const chat = await a.open(b, "Delete this with me");
  assert.equal((await b.chats()).some((c) => c.id === chat), true);

  assert.equal((await a.call("DELETE", "/api/account")).statusCode, 204);
  assert.equal((await a.get("/api/me")).statusCode, 401);
  assert.equal((await b.chats()).some((c) => c.id === chat), false);
  const rows = await t.sql`select id from identity.accounts where id = ${a.accountId}`;
  assert.equal(rows.length, 0);
});
