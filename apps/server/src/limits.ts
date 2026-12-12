import type { Db } from "./db.ts";

/** Records the action and returns true, or returns false if the limit is already used up. */
export async function withinLimit(db: Db, accountId: string, kind: string, max: number, hours: number): Promise<boolean> {
  const [row] = await db<{ used: number }[]>`
    select count(*)::int as used from identity.limited_actions
    where account_id = ${accountId} and kind = ${kind} and at > now() - make_interval(hours => ${hours})`;
  if (row!.used >= max) return false;
  await db`insert into identity.limited_actions (account_id, kind) values (${accountId}, ${kind})`;
  return true;
}
