import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { after, before, test } from "node:test";
import { setUp } from "./helpers.ts";

let t: Awaited<ReturnType<typeof setUp>>;
before(async () => { t = await setUp({ skipLoginCode: true }); });
after(async () => {
  await t.tearDown();
  assert.deepEqual(t.leaks(), []);
});

test("with codes off, a phone number signs you in to the same account each time", async () => {
  const p = t.newcomer();
  for (let i = 0; i < 8; i++) {
    const res = await p.post("/api/login/code", { phone: p.phone });
    assert.deepEqual(res.json(), { signedIn: true });
    p.cookie = String(res.headers["set-cookie"]).split(";")[0]!;
    assert.equal((await p.me()).stage, "age");
  }
  assert.equal((await t.sql`select 1 from identity.accounts`).length, 1);
});

test("testing shortcuts don't work in production", () => {
  const setting = (NODE_ENV: string) => execFileSync(process.execPath,
    ["-e", `import(${JSON.stringify(new URL("../src/config.ts", import.meta.url).href)}).then((m) => console.log(m.config.skipLoginCode, m.config.devTools, m.rules.crowdMinimum))`],
    { env: { NODE_ENV, SKIP_LOGIN_CODE: "1", CROWD_MINIMUM: "2", DEV_TOOLS: "1", DATABASE_URL: "x", HASH_SECRET: "x", WEB_ORIGIN: "x" }, encoding: "utf8" }).trim();
  assert.equal(setting("development"), "true true 2");
  assert.equal(setting("production"), "false false 20");
});
