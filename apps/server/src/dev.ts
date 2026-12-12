import { randomBytes, randomInt } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { gridDisk, latLngToCell } from "h3-js";
import { z } from "zod";
import { GRID_RESOLUTION, TEST_ACCOUNTS, TEST_PLACE } from "@touch-grass/shared";
import { currentAlias, hash, shuffleName, signInWithPhone, takeName } from "./accounts.ts";
import type { Chats } from "./chats.ts";
import { config } from "./config.ts";
import type { Sql } from "./db.ts";
import { UserError } from "./errors.ts";
import { setStatus } from "./nearby.ts";
import { finishVerification, requestVerification, updateProfile } from "./profiles.ts";

// Fake users for trying the app alone. Never registered in production.

const statuses = [
  "Bored at the airport, anyone for coffee?",
  "Looking for a fourth for doubles tennis",
  "First week in town. What should I eat?",
  "Reading in the park, happy to be interrupted",
  "Anyone else hear that thunder?",
  "Walking the dog, he's very friendly",
  "Is the farmers' market still on?",
  "Need a pub quiz team tonight",
];
const people = [
  ["Priya Sharma", "Runs the Thursday life drawing class"], ["Priya Nair", "Plays bass in Low Tide"], ["Tom Okafor", "Bakes at Crumb on Elm Street"],
  ["Marta Kowalska", "Teaches cello"], ["José Álvarez", "Always has a dog with him"], ["Wen Li", "Allotment 14"],
  ["Aoife Byrne", "Goalkeeper, Sunday league"], ["Samuel Adeyemi", "Night shift at the library"], ["Hana Suzuki", "Cycles everywhere"], ["Daniel Osei", "Runs the quiz at the Crown"],
] as const;
const openings = ["Hey, is it always this quiet round here?", "Hi! Do you know anywhere good for lunch?", "Are you at the concert too?"];
const replies = ["Ha, same here.", "Good question. What do you think?", "I was just about to say that.", "Tell me more.", "Not sure, I only just got here."];
const pick = <T>(items: T[]): T => items[randomInt(items.length)]!;

let lastCode: string | null = null;
export const rememberCode = (code: string) => void (lastCode = code);

export function registerDevTools(
  app: FastifyInstance, sql: Sql, chats: Chats,
  who: (req: FastifyRequest) => Promise<string>, signIn: (reply: FastifyReply, token: string) => FastifyReply,
): void {
  if (config.production) throw new Error("Developer tools must not run in production");

  const testPhones = TEST_ACCOUNTS.map((t) => hash("phone", t.phone));

  /** Removes fake users and everything said to them. Can include the test accounts. Never touches anyone else. */
  async function clear(include: { testAccounts: boolean }): Promise<void> {
    await sql.begin(async (tx) => {
      const phones = include.testAccounts ? testPhones : [];
      const going = (await tx<{ id: string }[]>`
        select id from identity.accounts where is_fake or phone_hmac = any(${phones}::bytea[])`).map((r) => r.id);
      const aliases = (await tx<{ id: string }[]>`
        select id from identity.aliases where account_id = any(${going})`).map((r) => r.id);
      await tx`delete from chat.chats where id in (select chat_id from chat.members where alias_id = any(${aliases}))`;
      await tx`delete from chat.reports where reported_alias_id = any(${aliases}) or reporter_alias_id = any(${aliases})`;
      await tx`delete from identity.accounts where id = any(${going})`;
    });
  }

  async function addPerson(phoneHash: Buffer, isFake: boolean, cell: string): Promise<string> {
    const [account] = await sql<{ id: string }[]>`
      insert into identity.accounts (phone_hmac, adult_declared_at, terms_accepted_at, is_fake)
      values (${phoneHash}, now(), now(), ${isFake}) returning id`;
    await shuffleName(sql, account!.id);
    await takeName(sql, account!.id);
    const alias = await currentAlias(sql, account!.id);
    // Dated ahead, so they count as active all day.
    await sql`insert into nearby.presence (alias_id, cell, last_active) values (${alias.id}, ${cell}, now() + interval '1 day')`;
    return account!.id;
  }

  async function addFakes(cell: string, count: number): Promise<string[]> {
    const cells = gridDisk(cell, 3);
    const ids: string[] = [];
    for (let i = 0; i < count; i++) {
      // The findable ones stay in the middle, so they are always in range of each other.
      const id = await addPerson(randomBytes(32), true, i < people.length ? cell : pick(cells));
      if (randomInt(3) === 0) await setStatus(sql, id, pick(statuses));
      // The first few can be found by name. The rest are verified too, so they can swap names.
      const [name, about] = people[i % people.length]!;
      await requestVerification(sql, id, name);
      await finishVerification(sql, id, true);
      await updateProfile(sql, id, { about, searchable: i < people.length, showDistance: i % 2 === 0 });
      ids.push(id);
    }
    await sql`update nearby.presence p set status_expires_at = now() + interval '1 day'
      from identity.aliases al where al.id = p.alias_id and al.account_id = any(${ids}) and p.status is not null`;
    return ids;
  }

  const nearbyId = async (account: string) => (await currentAlias(sql, account)).id;
  async function profileId(account: string): Promise<string> {
    const [row] = await sql<{ id: string }[]>`select id from identity.aliases where account_id = ${account} and kind = 'profile'`;
    if (!row) throw new UserError(409, "not_searchable", "Let people find you by name first.");
    return row.id;
  }

  // While test data loads, fake users stay quiet. Otherwise they'd answer the chats being set up.
  let loading = false;

  async function loadTestData(): Promise<void> {
    const cell = latLngToCell(TEST_PLACE[0], TEST_PLACE[1], GRID_RESOLUTION);
    await clear({ testAccounts: true });
    const [, , tom, marta, , wen, aoife, samuel] = await addFakes(cell, 45) as [string, string, string, string, string, string, string, string];
    const [alice, ben, chloe] = await Promise.all(testPhones.map((p) => addPerson(p, false, cell))) as [string, string, string];
    // Old enough that changing username can be tried straight away.
    await sql`update identity.aliases set created_at = now() - interval '2 days' where account_id = any(${[alice, ben, chloe]})`;

    await requestVerification(sql, alice, TEST_ACCOUNTS[0].name);
    await finishVerification(sql, alice, true);
    await updateProfile(sql, alice, { about: "Paints the canal boats", searchable: true, showDistance: true });
    await setStatus(sql, alice, "Sketching by the Serpentine");
    await requestVerification(sql, ben, TEST_ACCOUNTS[1].name);
    await finishVerification(sql, ben, true);
    await updateProfile(sql, ben, { about: "Repairs old radios", searchable: false, showDistance: false });
    await setStatus(sql, ben, "Anyone for a game of chess?");
    await requestVerification(sql, chloe, TEST_ACCOUNTS[2].name, { about: "Grows prize tomatoes", searchable: true });

    /** Starts an accepted chat and plays the lines in turn, beginning with the person who wrote first. */
    async function talk(from: string, to: string, minutesAgo: number, found: "nearby" | "search", [first, ...rest]: [string, ...string[]]) {
      const { chatId } = found === "nearby"
        ? await chats.open(from, await nearbyId(to), first)
        : await chats.openFromSearch(from, await profileId(to), first);
      await chats.answer(to, chatId, "accept");
      for (const [i, line] of rest.entries()) await chats.send(i % 2 === 0 ? to : from, chatId, line);
      await chats.markRead(alice, chatId);
      await age(chatId, minutesAgo);
      return chatId;
    }
    const age = (chatId: string, minutesAgo: number) => sql`
      update chat.messages m set created_at = now() - make_interval(mins => ${minutesAgo} + (c.last_seq - m.seq) * 2)
      from chat.chats c where c.id = m.chat_id and c.id = ${chatId}`;

    // One of each, from Alice's side.
    const request = await chats.open(samuel, await nearbyId(alice), "Hi! Do you know anywhere good for lunch?");
    await age(request.chatId, 4);
    const searched = await chats.openFromSearch(wen, await profileId(alice), "I think you painted my uncle's boat. Was it the red one?");
    await age(searched.chatId, 9);
    await talk(alice, ben, 12, "nearby", ["Is that your radio I can hear?", "Guilty. Too loud?", "Not at all, turn it up", "Ha. Any requests?"]);
    const offered = await talk(aoife, alice, 25, "nearby", ["Did you see the heron?", "Yes! It stole someone's sandwich", "That was my sandwich"]);
    await chats.offer(aoife, offered);
    const revealed = await talk(tom, alice, 50, "nearby", ["You were asking about good bread", "I was. Any tips?", "Come by the bakery, I'll tell you who I am"]);
    await chats.reveal(tom, revealed);
    await talk(alice, marta, 90, "search", ["Are you still teaching beginners?", "I am. Who's this?"]);
    const waiting = await chats.open(alice, await nearbyId(marta), "Was that you playing the cello?");
    await age(waiting.chatId, 140);
    // Something unread in an open chat, as well as the two requests.
    const [withBen] = (await chats.list(ben)).filter((c) => c.state === "open");
    await chats.send(ben, withBen!.id, "I've got jazz or the cricket");
  }

  app.get("/api/dev/code", async () => ({ code: lastCode }));

  app.post("/api/dev/people", async (req, reply) => {
    await who(req);
    const { cell, count } = z.object({ cell: z.string(), count: z.number().int().min(0).max(300) }).parse(req.body);
    await clear({ testAccounts: false });
    await addFakes(cell, count);
    return reply.code(204).send();
  });

  // These two work without signing in, because they are how you get started.
  app.post("/api/dev/test-data", async (_req, reply) => {
    if (loading) throw new UserError(409, "loading", "Test data is already loading.");
    loading = true;
    try {
      await loadTestData();
    } finally {
      loading = false;
    }
    return reply.code(204).send();
  });
  app.post("/api/dev/sign-in", async (req, reply) => {
    const { phone } = z.object({ phone: z.enum(TEST_ACCOUNTS.map((t) => t.phone)) }).parse(req.body);
    const [exists] = await sql`select 1 from identity.accounts where phone_hmac = ${hash("phone", phone)}`;
    if (!exists) throw new UserError(409, "no_test_data", "Load the test data first.");
    return signIn(reply, await signInWithPhone(sql, phone)).code(204).send();
  });

  app.post("/api/dev/verify", async (req, reply) => {
    await finishVerification(sql, await who(req), z.object({ approve: z.boolean() }).parse(req.body).approve);
    return reply.code(204).send();
  });

  app.post("/api/dev/request", async (req, reply) => {
    const account = await who(req);
    const { from } = z.object({ from: z.enum(["nearby", "search"]) }).parse(req.body);
    const me = await currentAlias(sql, account);
    const [fake] = await sql<{ id: string }[]>`
      select a.id from identity.accounts a join identity.aliases al on al.account_id = a.id
      where a.is_fake and not exists (
        select 1 from chat.members x join chat.members y on y.chat_id = x.chat_id
        where x.alias_id = al.id and y.alias_id = ${me.id})
      order by random() limit 1`;
    if (!fake) throw new UserError(409, "no_fakes", "Add some fake users first.");
    if (from === "nearby") await chats.open(fake.id, me.id, pick(openings));
    else await chats.openFromSearch(fake.id, await profileId(account), pick(openings));
    return reply.code(204).send();
  });

  const pause = () => new Promise((resolve) => setTimeout(resolve, 1500).unref());
  async function respond(chatId: string, account: string): Promise<void> {
    const [fake] = await sql`select 1 from identity.accounts where id = ${account} and is_fake`;
    if (!fake) return;
    await pause();
    await chats.answer(account, chatId, "accept").catch((error) => {
      // They wrote first, so there is nothing to accept.
      if (!(error instanceof UserError && error.code === "not_yours")) throw error;
    });
    await pause();
    await chats.send(account, chatId, pick(replies));
  }
  chats.onDelivered = (chatId, account) => {
    if (loading) return;
    respond(chatId, account).catch((error) => {
      if (!(error instanceof UserError)) console.error(error);
    });
  };
  chats.onOffered = (chatId, account) => {
    if (loading) return;
    (async () => {
      const [fake] = await sql`select 1 from identity.accounts where id = ${account} and is_fake`;
      if (!fake) return;
      await pause();
      await chats.swap(account, chatId);
    })().catch((error) => {
      if (!(error instanceof UserError)) console.error(error);
    });
  };
}
