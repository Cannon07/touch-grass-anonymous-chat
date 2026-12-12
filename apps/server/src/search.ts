import { cellToParent, gridDistance } from "h3-js";
import type { DistanceBand, SearchResults } from "@touch-grass/shared";
import { blockedWith, hiddenFrom } from "./blocks.ts";
import { rules } from "./config.ts";
import type { Db, Sql } from "./db.ts";
import { UserError } from "./errors.ts";
import { withinLimit } from "./limits.ts";
import { findAround } from "./nearby.ts";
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
  where pr.searchable and pr.state = 'verified' and pr.account_id <> ${accountId} and not ${hiddenFrom(db, accountId)}`;

export async function search(sql: Sql, accountId: string, query: string): Promise<SearchResults> {
  const words = searchWords(query);
  if (words.join("").length < 3) throw new UserError(422, "short_query", "Type at least three letters of their name.");
  if (!(await withinLimit(sql, accountId, "search", rules.searchesPerDay, 24))) {
    throw new UserError(429, "too_many_searches", "You've searched as much as you can today. Try again tomorrow.");
  }
  // Words hold only letters, marks and digits, so they can't contain LIKE wildcards.
  const found = await sql<Found[]>`
    select al.id, pr.account_id, pr.real_name, pr.about, pr.photo, pr.show_distance, ${blockedWith(sql, accountId)} as blocked
    ${visible(sql, accountId)} and pr.search_name like all(${words.map((w) => `% ${w}%`)})
    order by pr.real_name, al.id limit ${rules.searchResults + 1}`;
  const shown = found.slice(0, rules.searchResults);
  const chats = await sql<{ chat_id: string; alias_id: string }[]>`
    select mine.chat_id, theirs.alias_id from identity.aliases me
    join chat.members mine on mine.alias_id = me.id and mine.is_sender and not mine.hidden
    join chat.members theirs on theirs.chat_id = mine.chat_id and theirs.alias_id = any(${shown.map((p) => p.id)})
    where me.account_id = ${accountId} and me.kind = 'search'`;
  const chatWith = new Map(chats.map((c) => [c.alias_id, c.chat_id]));
  const bands = await distances(sql, accountId, shown);
  return {
    people: shown.map((p) => ({ id: p.id, ...realPerson(p), distance: bands.get(p.id) ?? null, chatId: chatWith.get(p.id) ?? null })),
    more: found.length > shown.length,
  };
}

/** Finds someone who would show up in the caller's search. */
export async function requireFound(db: Db, accountId: string, id: string): Promise<Found> {
  const [person] = await db<Found[]>`
    select al.id, pr.account_id, pr.real_name, pr.about, pr.photo, pr.show_distance, ${blockedWith(db, accountId)} as blocked
    ${visible(db, accountId)} and al.id = ${id}`;
  if (!person) throw new UserError(404, "gone", "They can't be found by name any more.");
  return person;
}

async function activeCell(db: Db, accountId: string): Promise<string | null> {
  const [row] = await db<{ cell: string | null }[]>`
    select p.cell from nearby.presence p join identity.aliases al on al.id = p.alias_id
    where al.account_id = ${accountId} and al.retired_at is null
      and p.last_active > now() - make_interval(mins => ${rules.activeMinutes})`;
  return row?.cell ?? null;
}

export function band(a: string, b: string): DistanceBand {
  let rings: number;
  try {
    rings = gridDistance(cellToParent(a, rules.distanceResolution), cellToParent(b, rules.distanceResolution));
  } catch {
    return "far"; // H3 can't compare cells that are very far apart.
  }
  return rings <= rules.distanceRings.nearby ? "nearby" : rings <= rules.distanceRings.area ? "area" : "far";
}

async function distances(sql: Sql, accountId: string, people: Found[]): Promise<Map<string, DistanceBand>> {
  const bands = new Map<string, DistanceBand>();
  const sharing = people.filter((p) => p.show_distance);
  const mine = sharing.length > 0 ? await activeCell(sql, accountId) : null;
  // With few people around, a band would make it easy to guess which nearby username is theirs.
  if (!mine || !(await findAround(sql, accountId, mine))) return bands;
  for (const p of sharing) {
    const theirs = await activeCell(sql, p.account_id);
    if (!theirs || !(await findAround(sql, p.account_id, theirs))) continue;
    const [blockedMe] = await sql`select 1 from identity.blocks where blocker_id = ${p.account_id} and blocked_id = ${accountId}`;
    if (!blockedMe) bands.set(p.id, band(mine, theirs));
  }
  return bands;
}
