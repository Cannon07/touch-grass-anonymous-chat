import { latLngToCell } from "h3-js";
import type { LightMyRequestResponse } from "fastify";
import type { WebSocket } from "ws";
import { GRID_RESOLUTION, type Chat, type Me, type Nearby, type SearchResults, type ServerEvent } from "@touch-grass/shared";
import { buildApp } from "../src/app.ts";
import { rules } from "../src/config.ts";
import { finishVerification } from "../src/profiles.ts";
import { connect, migrate } from "../src/db.ts";

const admin = "postgres://touchgrass:local-only@127.0.0.1:5440/touchgrass";
const TEST_DB = "touchgrass_test";

export const park = latLngToCell(51.5073, -0.1657, GRID_RESOLUTION);

export async function setUp(options: { devTools?: boolean; skipLoginCode?: boolean } = {}) {
  const root = connect(admin);
  await root.unsafe(`drop database if exists ${TEST_DB} with (force)`);
  await root.unsafe(`create database ${TEST_DB}`);
  await root.end();
  const sql = connect(admin.replace(/touchgrass$/, TEST_DB));
  await migrate(sql);

  const codes = new Map<string, string>();
  const app = await buildApp(sql, { sendCode: (phone, code) => void codes.set(phone, code), devTools: options.devTools ?? false, skipLoginCode: options.skipLoginCode ?? false });
  await app.ready();
  // Everything any browser was sent, for checkPrivacy.
  const seen: { by: Person; what: string }[] = [];
  const people: Person[] = [];
  const sockets: WebSocket[] = [];
  let nextPhone = 7700900000;
  let nextIp = 1;

  class Person {
    phone = `+44${nextPhone++}`;
    ip = `10.0.${nextIp >> 8}.${nextIp++ & 255}`;
    cookie = "";
    accountId = "";
    username = "";
    realName = "";
    /** People who searched for them or whom they told. Anyone else being sent their name is a leak. */
    knownTo = new Set<Person>([this]);

    async call(method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object): Promise<LightMyRequestResponse> {
      const res = await app.inject({ method, url, remoteAddress: this.ip, headers: { cookie: this.cookie }, ...(payload && { payload }) });
      seen.push({ by: this, what: res.body + JSON.stringify(res.headers) });
      return res;
    }
    get = (url: string) => this.call("GET", url);
    post = (url: string, payload?: object) => this.call("POST", url, payload);

    code = () => codes.get(this.phone)!;
    async logIn() {
      await this.post("/api/login/code", { phone: this.phone });
      const res = await this.post("/api/login/verify", { phone: this.phone, code: this.code() });
      this.cookie = String(res.headers["set-cookie"]).split(";")[0]!;
      const [row] = await sql`select id from identity.accounts order by created_at desc limit 1`;
      this.accountId ||= row!.id;
      return res;
    }
    me = async () => (await this.get("/api/me")).json<Me>();
    nearby = async (cell = park) => (await this.post("/api/nearby", { cell })).json<Nearby>();
    chats = async () => (await this.get("/api/chats")).json<Chat[]>();
    /** The ID this person's list shows for someone, or undefined if they aren't in it. */
    async find(other: { username: string }, cell = park) {
      const list = await this.nearby(cell);
      return list.enough ? list.people.find((p) => p.name === other.username)?.id : undefined;
    }
    async open(other: Person, text = "Hello there"): Promise<string> {
      const res = await this.post(`/api/nearby/${await this.find(other)}/chat`, { text });
      return res.json().chatId;
    }
    async changeUsername() {
      await sql`update identity.aliases set created_at = created_at - interval '2 days' where account_id = ${this.accountId}`;
      await this.post("/api/me/username/shuffle");
      const me = (await this.post("/api/me/username")).json<Me>();
      if (me.stage === "ready") this.username = me.username;
      return me;
    }
    async verify(realName: string, settings: { searchable?: boolean; showDistance?: boolean } = {}) {
      this.realName = realName;
      await this.post("/api/me/verify", { name: realName });
      await finishVerification(sql, this.accountId, true);
      return this.call("PUT", "/api/me/profile", { about: "Plays the tuba", searchable: false, showDistance: false, ...settings });
    }
    search = async (name: string) => (await this.post("/api/search", { name })).json<SearchResults>().people;
    async live(): Promise<ServerEvent[]> {
      const events: ServerEvent[] = [];
      const socket: WebSocket = await app.injectWS("/api/live", { headers: { cookie: this.cookie } });
      sockets.push(socket);
      socket.on("message", (data) => {
        seen.push({ by: this, what: String(data) });
        events.push(JSON.parse(String(data)));
      });
      return events;
    }
  }

  async function join(cell: string | null = park): Promise<Person> {
    const person = new Person();
    people.push(person);
    await person.logIn();
    await person.post("/api/me/age", { birthDate: "1990-05-17", acceptTerms: true });
    const me = (await person.post("/api/me/username")).json<Me>();
    if (me.stage === "ready") person.username = me.username;
    if (cell) await person.nearby(cell);
    return person;
  }

  return {
    app, sql, join,
    newcomer: () => { const p = new Person(); people.push(p); return p; },
    /** Enough other people for the list to open up. */
    crowd: async (count = rules.crowdMinimum, cell = park) => { for (let i = 0; i < count; i++) await join(cell); },
    /** No browser was ever sent anyone's account ID or phone number, including its own. */
    leaks(): string[] {
      const found: string[] = [];
      for (const { by, what } of seen) {
        for (const p of people) {
          if (p.accountId && what.includes(p.accountId)) found.push(`${by.username} was sent the account ID of ${p.username}`);
          if (p.realName && !p.knownTo.has(by) && what.includes(p.realName)) found.push(`${by.username} was sent the real name of ${p.username}`);
          if (what.includes(p.phone.slice(1))) found.push(`${by.username} was sent the phone number of ${p.username}`);
        }
      }
      return found;
    },
    async tearDown() {
      for (const s of sockets) s.terminate();
      await app.close();
      await sql.end();
    },
  };
}

export const settle = () => new Promise((resolve) => setTimeout(resolve, 50));
