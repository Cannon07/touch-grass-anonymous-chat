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

test("signing up: code, age, username, city", async () => {
  const p = t.newcomer();
  assert.equal((await p.get("/api/me")).statusCode, 401);
  await p.logIn();
  assert.equal((await p.me()).stage, "age");
  assert.equal((await p.post("/api/me/username")).statusCode, 403);
  const me = (await p.post("/api/me/age", { birthDate: "1990-05-17", acceptTerms: true })).json();
  assert.equal(me.stage, "username");
  assert.match(me.candidate, /^[a-z]+\d{2,3}$/);
  const { candidate } = (await p.post("/api/me/username/shuffle")).json();
  const afterName = (await p.post("/api/me/username", { name: "my_instagram" })).json();
  assert.equal(afterName.stage, "city");
  const ready = (await p.post("/api/me/city", { city: "Bengaluru" })).json();
  assert.equal(ready.stage, "ready");
  assert.equal(ready.username, candidate, "the name is the shuffled one, not one the browser sent");
  assert.equal(ready.city, "Bengaluru");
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

test("usernames change at most once a day", async () => {
  const p = await t.join();
  await p.post("/api/me/username/shuffle");
  assert.equal((await p.post("/api/me/username")).statusCode, 429);
  const old = p.username;
  await p.changeUsername();
  assert.notEqual(p.username, old);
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
