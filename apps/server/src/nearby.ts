import { createHash } from "node:crypto";
import { getResolution, gridDisk, gridDistance, isValidCell } from "h3-js";
import { GRID_RESOLUTION, type Nearby } from "@touch-grass/shared";
import { currentAlias } from "./accounts.ts";
import { blockedWith, hiddenFrom } from "./blocks.ts";
import { rules } from "./config.ts";
import type { Db, Sql } from "./db.ts";
import { UserError } from "./errors.ts";
import { withinLimit } from "./limits.ts";
import { screen } from "./screen.ts";

interface Candidate {
  id: string;
  account_id: string;
  name: string;
  status: string | null;
  cell: string;
  /** Still listed despite a block, because hiding them would give away who they are. */
  blocked: boolean;
}

async function setPresence(sql: Sql, accountId: string, aliasId: string, cell: string): Promise<string> {
  const [before] = await sql<{ cell: string | null }[]>`select cell from nearby.presence where alias_id = ${aliasId}`;
  // Anyone jumping around the map faster than real travel stays where they were. Without this,
  // faking locations would be a cheap way to read lists all over a city.
  const moved = !!before?.cell && before.cell !== cell;
  const kept = moved && !(await withinLimit(sql, accountId, "move", rules.movesPerHour, 1)) ? before.cell! : cell;
  await sql`
    insert into nearby.presence (alias_id, cell) values (${aliasId}, ${kept})
    on conflict (alias_id) do update set cell = excluded.cell, last_active = now()`;
  return kept;
}

export async function findAround(db: Db, accountId: string, cell: string): Promise<{ ring: number; people: Candidate[] } | null> {
  const around = await db<Candidate[]>`
    select al.id, al.account_id, al.name, p.cell,
      case when p.status_expires_at > now() then p.status end as status,
      ${blockedWith(db, accountId)} as blocked
    from nearby.presence p join identity.aliases al on al.id = p.alias_id
    where p.cell = any(${gridDisk(cell, rules.maxRings)})
      and p.last_active > now() - make_interval(mins => ${rules.activeMinutes})
      and al.retired_at is null and al.visible_from <= now()
      and al.account_id <> ${accountId}
      and not ${hiddenFrom(db, accountId)}`;
  const withRing = around.map((person) => ({ person, ring: gridDistance(cell, person.cell) }));
  for (let ring = 1; ring <= rules.maxRings; ring++) {
    const people = withRing.filter((p) => p.ring <= ring);
    if (people.length >= rules.crowdMinimum) return { ring, people: people.map((p) => p.person) };
  }
  return null;
}

export async function getNearby(sql: Sql, accountId: string, cell: string): Promise<Nearby> {
  if (!isValidCell(cell) || getResolution(cell) !== GRID_RESOLUTION) {
    throw new UserError(422, "cell", "That location isn't valid.");
  }
  const me = await currentAlias(sql, accountId);
  const found = await findAround(sql, accountId, await setPresence(sql, accountId, me.id, cell));
  if (!found) return { enough: false, needed: rules.crowdMinimum };

  // A fixed shuffle for each viewer. Any meaningful order, such as by distance or last activity,
  // would give something away.
  const order = (id: string) => createHash("sha256").update(me.id + id).digest("hex");
  const shown = found.people
    .map((p) => ({ p, key: order(p.id) }))
    .sort((a, b) => Number(!a.p.status) - Number(!b.p.status) || (a.key < b.key ? -1 : 1))
    .slice(0, rules.listMaximum)
    .map(({ p }) => p);
  const chats = await sql<{ chat_id: string; alias_id: string }[]>`
    select mine.chat_id, theirs.alias_id
    from chat.members mine join chat.members theirs on theirs.chat_id = mine.chat_id and theirs.alias_id <> mine.alias_id
    where mine.alias_id = ${me.id} and not mine.hidden and theirs.alias_id = any(${shown.map((p) => p.id)})`;
  const chatWith = new Map(chats.map((c) => [c.alias_id, c.chat_id]));
  return {
    enough: true,
    total: found.people.length,
    withinKm: Math.max(1, Math.round(found.ring * rules.ringKm)),
    people: shown.map((p) => ({ id: p.id, name: p.name, status: p.status, chatId: chatWith.get(p.id) ?? null })),
  };
}

/**
 * Finds someone in the caller's nearby list. Having left, changed username and blocked you all give
 * the same answer, so it can't be used to find out which one happened.
 */
export async function requireNearby(db: Db, accountId: string, aliasId: string): Promise<Candidate> {
  const me = await currentAlias(db, accountId);
  const [mine] = await db<{ cell: string | null }[]>`select cell from nearby.presence where alias_id = ${me.id}`;
  const found = mine?.cell ? await findAround(db, accountId, mine.cell) : null;
  const person = found?.people.find((p) => p.id === aliasId);
  if (!person) throw new UserError(404, "gone", "They're no longer nearby.");
  return person;
}

export async function setStatus(sql: Sql, accountId: string, text: string): Promise<void> {
  const me = await currentAlias(sql, accountId);
  const status = text.trim().replace(/\s+/g, " ") || null;
  if (status) screen(status);
  await sql`
    insert into nearby.presence (alias_id, status, status_expires_at, last_active)
    values (${me.id}, ${status}, now() + make_interval(hours => ${rules.statusHours}), now())
    on conflict (alias_id) do update set status = excluded.status, status_expires_at = excluded.status_expires_at`;
}
