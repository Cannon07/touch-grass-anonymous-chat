import type { LightMyRequestResponse } from "fastify";
import type { WebSocket } from "ws";
import type { Chat, Me, Nearby, SearchResults, ServerEvent } from "@touch-grass/shared";
import { buildApp } from "../src/app.ts";
import { rules } from "../src/config.ts";
import { connect, migrate } from "../src/db.ts";

const admin = "postgres://touchgrass:local-only@127.0.0.1:5440/touchgrass";
const TEST_DB = "touchgrass_test";

export const park = "London";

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
  const seen: { by: Person; url: string; what: string }[] = [];
  const people: Person[] = [];
  const sockets: WebSocket[] = [];
  let nextPhone = 7700900000;
  let nextIp = 1;
  let nextPerson = 1;

  class Person {
    phone = `+44${nextPhone++}`;
    ip = `10.0.${nextIp >> 8}.${nextIp++ & 255}`;
    cookie = "";
    accountId = "";
    username = "";
    realName = "";
    /** People who looked them up or whom they told in a chat. */
    knownTo = new Set<Person>([this]);

    async call(method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object): Promise<LightMyRequestResponse> {
      const res = await app.inject({ method, url, remoteAddress: this.ip, headers: { cookie: this.cookie }, ...(payload && { payload }) });
      seen.push({ by: this, url, what: res.body + JSON.stringify(res.headers) });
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
    nearby = async () => (await this.post("/api/nearby")).json<Nearby>();
    chats = async () => (await this.get("/api/chats")).json<Chat[]>();
    /** The ID this person's list shows for someone, or undefined if they aren't in it. */
    async find(other: { realName?: string; username?: string }) {
      const list = await this.nearby();
      const target = other.realName || other.username;
      return list.enough ? list.people.find((p) => p.name === target)?.id : undefined;
    }
    async open(other: Person, text = "Hello there"): Promise<string> {
      other.knownTo.add(this);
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
    async verify(realName: string, settings: { about?: string; searchable?: boolean; showDistance?: boolean } = {}) {
      this.realName = realName;
      return this.call("PUT", "/api/me/profile", { name: realName, about: "Plays the tuba", searchable: false, showDistance: false, ...settings });
    }
    search = async (name: string) => (await this.post("/api/search", { name })).json<SearchResults>().people;
    async live(): Promise<ServerEvent[]> {
      const events: ServerEvent[] = [];
      const socket: WebSocket = await app.injectWS("/api/live", { headers: { cookie: this.cookie } });
      sockets.push(socket);
      socket.on("message", (data) => {
        seen.push({ by: this, url: "/api/live", what: String(data) });
        events.push(JSON.parse(String(data)));
      });
      return events;
    }
  }

  async function join(city: string | null = park, realName = `Alex Walker${nextPerson++}`): Promise<Person> {
    const person = new Person();
    people.push(person);
    await person.logIn();
    await person.post("/api/me/age", { birthDate: "1990-05-17", acceptTerms: true });
    const me = (await person.post("/api/me/name", { name: realName, about: "Lives nearby", searchable: false, ...(city ? { city } : {}) })).json<Me>();
    if (me.stage === "ready") {
      person.username = me.username;
      person.realName = me.profile.state === "verified" ? me.profile.name : realName;
      await person.nearby();
    }
    return person;
  }

  return {
    app, sql, join,
    newcomer: () => { const p = new Person(); people.push(p); return p; },
    /** Enough other people for the list to open up. */
    crowd: async (count = rules.crowdMinimum, city = park) => { for (let i = 0; i < count; i++) await join(city); },
    /** No browser was ever sent anyone's account ID, phone number, or an unrevealed sender's real name in chat/search. */
    leaks(): string[] {
      const found: string[] = [];
      for (const { by, url, what } of seen) {
        for (const p of people) {
          if (p.accountId && what.includes(p.accountId)) found.push(`${by.realName || by.username} was sent the account ID of ${p.realName || p.username}`);
          if (url !== "/api/nearby" && p.realName && !p.knownTo.has(by) && what.includes(p.realName)) {
            found.push(`${by.realName} was sent the real name of ${p.realName} at ${url}`);
          }
          if (what.includes(p.phone.slice(1))) found.push(`${by.realName || by.username} was sent the phone number of ${p.realName || p.username}`);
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
