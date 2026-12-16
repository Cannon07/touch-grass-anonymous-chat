import type { DistanceBand, SearchResult, SearchResults } from "@touch-grass/shared";
import { hash } from "./accounts.ts";
import { blockedWith, hiddenFrom } from "./blocks.ts";
import { rules } from "./config.ts";
import type { Db, Sql } from "./db.ts";
import { UserError } from "./errors.ts";
import { withinLimit } from "./limits.ts";
import { findInCity } from "./nearby.ts";
import { realPerson, searchWords } from "./profiles.ts";

interface Found {
  id: string;
  account_id: string;
  real_name: string;
  about: string;
  photo: Buffer | null;
  show_distance: boolean;
  blocked: boolean;
}

const visible = (db: Db, accountId: string) => db`
  from identity.profiles pr
  join identity.aliases al on al.account_id = pr.account_id and al.kind = 'profile'
  where pr.searchable and pr.account_id <> ${accountId} and not ${hiddenFrom(db, accountId)}`;

const reachable = (db: Db, accountId: string) => db`
  from identity.profiles pr
  join identity.aliases al on al.account_id = pr.account_id and al.kind = 'profile'
  where pr.account_id <> ${accountId} and not ${hiddenFrom(db, accountId)}`;

async function toSearchResults(sql: Sql, accountId: string, shown: Found[]): Promise<SearchResult[]> {
  if (shown.length === 0) return [];
  const chats = await sql<{ chat_id: string; alias_id: string }[]>`
    select mine.chat_id, theirs.alias_id from identity.aliases me
    join chat.members mine on mine.alias_id = me.id and mine.is_sender and not mine.hidden
    join chat.members theirs on theirs.chat_id = mine.chat_id and theirs.alias_id = any(${shown.map((p) => p.id)})
    where me.account_id = ${accountId} and me.kind = 'search'`;
  const chatWith = new Map(chats.map((c) => [c.alias_id, c.chat_id]));
  const bands = await distances(sql, accountId, shown);
  return shown.map((p) => ({
    id: p.id,
    ...realPerson(p),
    distance: bands.get(p.id) ?? null,
    chatId: chatWith.get(p.id) ?? null,
  }));
}

export async function search(sql: Sql, accountId: string, query: string): Promise<SearchResults> {
  const words = searchWords(query);
  if (words.join("").length < 3) throw new UserError(422, "short_query", "Type at least three letters of their name.");
  if (!(await withinLimit(sql, accountId, "search", rules.searchesPerDay, 24))) {
    throw new UserError(429, "too_many_searches", "You've searched as much as you can today. Try again tomorrow.");
  }
  const found = await sql<Found[]>`
    select al.id, pr.account_id, pr.real_name, pr.about, pr.photo, pr.show_distance, ${blockedWith(sql, accountId)} as blocked
    ${visible(sql, accountId)} and pr.search_name like all(${words.map((w) => `% ${w}%`)})
    order by pr.real_name, al.id limit ${rules.searchResults + 1}`;
  const shown = found.slice(0, rules.searchResults);
  return {
    people: await toSearchResults(sql, accountId, shown),
    more: found.length > shown.length,
  };
}

function normaliseContactPhone(input: string): string | null {
  const raw = input.replace(/[\s().-]/g, "");
  if (/^\+[1-9]\d{7,14}$/.test(raw)) return raw;
  return null;
}

/** Matches normalized phone numbers against registered Touch Grass accounts via HMAC without exposing phone numbers. */
export async function matchContacts(sql: Sql, accountId: string, phones: string[]): Promise<SearchResult[]> {
  const hashes = [...new Set(phones.map(normaliseContactPhone).filter((p): p is string => Boolean(p)))].map((p) => hash("phone", p));
  if (hashes.length === 0) return [];
  const found = await sql<Found[]>`
    select al.id, pr.account_id, pr.real_name, pr.about, pr.photo, pr.show_distance, ${blockedWith(sql, accountId)} as blocked
    from identity.accounts a
    join identity.profiles pr on pr.account_id = a.id
    join identity.aliases al on al.account_id = a.id and al.kind = 'profile'
    where a.phone_hmac = any(${hashes}::bytea[])
      and pr.account_id <> ${accountId}
      and not ${hiddenFrom(sql, accountId)}
    order by pr.real_name, al.id`;
  return toSearchResults(sql, accountId, found);
}

/** Resolves a shareable anonymous-message link (/#to/:id or /#to/:username) to the person behind it. */
export async function byLink(sql: Sql, accountId: string, rawId: string): Promise<{ person: SearchResult | null; isSelf: boolean }> {
  const id = rawId.trim().replace(/^@+/, "");
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
  const match = (db: Db) => (isUuid ? db`al.id = ${id}` : db`lower(pr.handle) = lower(${id})`);
  const [self] = await sql`
    select 1 from identity.aliases al
    join identity.profiles pr on pr.account_id = al.account_id
    where al.kind = 'profile' and al.account_id = ${accountId} and ${match(sql)}`;
  if (self) return { person: null, isSelf: true };
  const [row] = await sql<Found[]>`
    select al.id, pr.account_id, pr.real_name, pr.about, pr.photo, pr.show_distance, ${blockedWith(sql, accountId)} as blocked
    ${reachable(sql, accountId)} and ${match(sql)}`;
  if (!row) return { person: null, isSelf: false };
  const [result] = await toSearchResults(sql, accountId, [row]);
  return { person: result ?? null, isSelf: false };
}

/** Finds someone reachable by profile ID (via search, contact match, or shareable link). */
export async function requireFound(db: Db, accountId: string, id: string): Promise<Found> {
  const [person] = await db<Found[]>`
    select al.id, pr.account_id, pr.real_name, pr.about, pr.photo, pr.show_distance, ${blockedWith(db, accountId)} as blocked
    ${reachable(db, accountId)} and al.id = ${id}`;
  if (!person) throw new UserError(404, "gone", "They're no longer available.");
  return person;
}

async function activeCity(db: Db, accountId: string): Promise<string | null> {
  const [row] = await db<{ city: string | null }[]>`
    select coalesce(p.city, a.city) as city
    from identity.accounts a
    left join identity.aliases al on al.account_id = a.id and al.kind = 'nearby' and al.retired_at is null
    left join nearby.presence p on p.alias_id = al.id
    where a.id = ${accountId}`;
  return row?.city ?? null;
}

export function band(a: string, b: string): DistanceBand {
  return a.trim().toLowerCase() === b.trim().toLowerCase() ? "nearby" : "far";
}

async function distances(sql: Sql, accountId: string, people: Found[]): Promise<Map<string, DistanceBand>> {
  const bands = new Map<string, DistanceBand>();
  const sharing = people.filter((p) => p.show_distance);
  const mine = sharing.length > 0 ? await activeCity(sql, accountId) : null;
  if (!mine || !(await findInCity(sql, accountId, mine))) return bands;
  for (const p of sharing) {
    const theirs = await activeCity(sql, p.account_id);
    if (!theirs || !(await findInCity(sql, p.account_id, theirs))) continue;
    const [blockedMe] = await sql`select 1 from identity.blocks where blocker_id = ${p.account_id} and blocked_id = ${accountId}`;
    if (!blockedMe) bands.set(p.id, band(mine, theirs));
  }
  return bands;
}
