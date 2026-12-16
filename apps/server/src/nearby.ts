import { createHash } from "node:crypto";
import type { Nearby } from "@touch-grass/shared";
import { currentAlias, currentCity } from "./accounts.ts";
import { blockedWith, hiddenFrom } from "./blocks.ts";
import { rules } from "./config.ts";
import type { Db, Sql } from "./db.ts";
import { UserError } from "./errors.ts";
import { realPerson } from "./profiles.ts";
import { screen } from "./screen.ts";

interface Candidate {
  id: string;
  account_id: string;
  name: string;
  about: string;
  photo: Buffer | null;
  status: string | null;
  last_active: Date;
  recent_messages: number;
  last_message_at: Date | null;
  /** Still listed despite a block, because hiding them would give away who they are. */
  blocked: boolean;
}

async function touchPresence(sql: Sql, aliasId: string, city: string): Promise<void> {
  await sql`
    insert into nearby.presence (alias_id, city, last_active) values (${aliasId}, ${city}, now())
    on conflict (alias_id) do update set city = excluded.city, last_active = now()`;
}

async function listCandidates(db: Db, accountId: string, city: string | null): Promise<Candidate[]> {
  return db<Candidate[]>`
    select al.id, al.account_id, pr.real_name as name, pr.about, pr.photo,
      coalesce(p.last_active, al.created_at) as last_active,
      case when p.status_expires_at > now() then p.status end as status,
      (select count(*)::int from chat.messages m
        join identity.aliases ma on ma.id = m.alias_id
        where ma.account_id = a.id and not m.withheld and m.created_at > now() - interval '7 days') as recent_messages,
      (select max(m.created_at) from chat.messages m
        join identity.aliases ma on ma.id = m.alias_id
        where ma.account_id = a.id and not m.withheld) as last_message_at,
      ${blockedWith(db, accountId)} as blocked
    from identity.aliases al
    join identity.accounts a on a.id = al.account_id
    join identity.profiles pr on pr.account_id = a.id
    left join identity.aliases nb on nb.account_id = a.id and nb.kind = 'nearby' and nb.retired_at is null
    left join nearby.presence p on p.alias_id = nb.id
    where ${city ? db`lower(coalesce(p.city, a.city)) = lower(${city})` : db`coalesce(p.city, a.city) is not null`}
      and al.kind = 'profile'
      and al.account_id <> ${accountId}
      and not ${hiddenFrom(db, accountId)}`;
}

export async function findInCity(db: Db, accountId: string, city: string): Promise<Candidate[] | null> {
  const people = await listCandidates(db, accountId, city);
  return people.length >= rules.crowdMinimum ? people : null;
}

async function findVisible(db: Db, accountId: string, city: string): Promise<{ scope: "city" | "anywhere"; people: Candidate[] } | null> {
  const local = await findInCity(db, accountId, city);
  if (local) return { scope: "city", people: local };
  // If nobody is around in their city, fall back to people in other cities.
  const anywhere = await listCandidates(db, accountId, null);
  return anywhere.length > 0 ? { scope: "anywhere", people: anywhere } : null;
}

function activityScore(c: Candidate): number {
  const replyBoost = c.recent_messages > 0 ? 12 * 3_600_000 + Math.min(c.recent_messages, 25) * 3_600_000 : 0;
  const lastTouch = Math.max(c.last_active.getTime(), c.last_message_at?.getTime() ?? 0);
  return lastTouch + replyBoost;
}

export async function getNearby(sql: Sql, accountId: string): Promise<Nearby> {
  const me = await currentAlias(sql, accountId);
  const city = await currentCity(sql, accountId);
  await touchPresence(sql, me.id, city);
  const found = await findVisible(sql, accountId, city);
  if (!found) return { enough: false, needed: rules.crowdMinimum, city };

  // Mix the most active people (who reply/chat & were recently on) with a randomized selection (up to 20 total).
  const order = (id: string) => createHash("sha256").update(accountId + id).digest("hex");
  const byActive = [...found.people].sort((a, b) => activityScore(b) - activityScore(a));
  const activeCount = Math.ceil(rules.listMaximum / 2);
  const topActive = byActive.slice(0, activeCount);
  const picked = new Set(topActive.map((p) => p.id));
  const randomRest = found.people
    .filter((p) => !picked.has(p.id))
    .map((p) => ({ p, key: order(`${p.id}:${Math.floor(Date.now() / 600_000)}`) }))
    .sort((a, b) => (a.key < b.key ? -1 : 1))
    .slice(0, rules.listMaximum - topActive.length)
    .map(({ p }) => p);
  const shown = [...topActive, ...randomRest]
    .map((p) => ({ p, key: order(p.id) }))
    .sort((a, b) => Number(!a.p.status) - Number(!b.p.status) || (a.key < b.key ? -1 : 1))
    .map(({ p }) => p);
  const chats = await sql<{ chat_id: string; alias_id: string }[]>`
    select mine.chat_id, theirs.alias_id
    from identity.aliases my_al
    join chat.members mine on mine.alias_id = my_al.id and mine.is_sender and not mine.hidden
    join chat.members theirs on theirs.chat_id = mine.chat_id and theirs.alias_id = any(${shown.map((p) => p.id)})
    where my_al.account_id = ${accountId}`;
  const chatWith = new Map(chats.map((c) => [c.alias_id, c.chat_id]));
  return {
    enough: true,
    total: found.people.length,
    city,
    scope: found.scope,
    people: shown.map((p) => ({
      id: p.id,
      ...realPerson({ real_name: p.name, about: p.about, photo: p.photo }),
      status: p.status,
      chatId: chatWith.get(p.id) ?? null,
    })),
  };
}

/** Finds someone in the caller's list (same city, or elsewhere when nobody is in their city). */
export async function requireNearby(db: Db, accountId: string, profileAliasId: string): Promise<Candidate> {
  const city = await currentCity(db, accountId);
  const found = await findVisible(db, accountId, city);
  const person = found?.people.find((p) => p.id === profileAliasId);
  if (!person) throw new UserError(404, "gone", "They're no longer available.");
  return person;
}

export async function setStatus(sql: Sql, accountId: string, text: string): Promise<void> {
  const me = await currentAlias(sql, accountId);
  const city = await currentCity(sql, accountId);
  const status = text.trim().replace(/\s+/g, " ") || null;
  if (status) screen(status);
  await sql`
    insert into nearby.presence (alias_id, city, status, status_expires_at, last_active)
    values (${me.id}, ${city}, ${status}, now() + make_interval(hours => ${rules.statusHours}), now())
    on conflict (alias_id) do update set status = excluded.status, status_expires_at = excluded.status_expires_at`;
}
