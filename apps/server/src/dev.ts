import { randomBytes, randomInt } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { gridDisk } from "h3-js";
import { z } from "zod";
import { currentAlias, shuffleName, takeName } from "./accounts.ts";
import type { Chats } from "./chats.ts";
import { config } from "./config.ts";
import type { Sql } from "./db.ts";
import { UserError } from "./errors.ts";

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
const openings = ["Hey, is it always this quiet round here?", "Hi! Do you know anywhere good for lunch?", "Are you at the concert too?"];
const replies = ["Ha, same here.", "Good question. What do you think?", "I was just about to say that.", "Tell me more.", "Not sure, I only just got here."];
const pick = <T>(items: T[]): T => items[randomInt(items.length)]!;

let lastCode: string | null = null;
export const rememberCode = (code: string) => void (lastCode = code);

export function registerDevTools(app: FastifyInstance, sql: Sql, chats: Chats, who: (req: FastifyRequest) => Promise<string>): void {
  if (config.production) throw new Error("Developer tools must not run in production");

  async function clear(): Promise<void> {
    await sql`delete from chat.chats where id in (
      select m.chat_id from chat.members m join identity.aliases al on al.id = m.alias_id
      join identity.accounts a on a.id = al.account_id where a.is_fake)`;
    await sql`delete from identity.accounts where is_fake`;
  }

  app.get("/api/dev/code", async () => ({ code: lastCode }));

  app.post("/api/dev/people", async (req, reply) => {
    await who(req);
    const { cell, count } = z.object({ cell: z.string(), count: z.number().int().min(0).max(300) }).parse(req.body);
    await clear();
    const cells = gridDisk(cell, 3);
    for (let i = 0; i < count; i++) {
      const [account] = await sql<{ id: string }[]>`
        insert into identity.accounts (phone_hmac, adult_declared_at, is_fake) values (${randomBytes(32)}, now(), true) returning id`;
      await shuffleName(sql, account!.id);
      await takeName(sql, account!.id);
      const alias = await currentAlias(sql, account!.id);
      const status = randomInt(3) === 0 ? pick(statuses) : null;
      // Dated ahead, so they count as active all day.
      await sql`insert into nearby.presence (alias_id, cell, last_active, status, status_expires_at)
        values (${alias.id}, ${pick(cells)}, now() + interval '1 day', ${status}, now() + interval '1 day')`;
    }
    return reply.code(204).send();
  });

  app.post("/api/dev/request", async (req, reply) => {
    const me = await currentAlias(sql, await who(req));
    const [fake] = await sql<{ id: string }[]>`
      select a.id from identity.accounts a join identity.aliases al on al.account_id = a.id
      where a.is_fake and not exists (
        select 1 from chat.members x join chat.members y on y.chat_id = x.chat_id
        where x.alias_id = al.id and y.alias_id = ${me.id})
      order by random() limit 1`;
    if (!fake) throw new UserError(409, "no_fakes", "Add some fake users first.");
    await chats.open(fake.id, me.id, pick(openings));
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
    respond(chatId, account).catch((error) => {
      if (!(error instanceof UserError)) console.error(error);
    });
  };
}
