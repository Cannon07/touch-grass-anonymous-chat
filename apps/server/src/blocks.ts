import type { Db } from "./db.ts";

// A block works on two levels.
//
// It always stops messages, whichever names the two people use. Those are stored as withheld: the
// writer sees them as sent, and the other person never sees them.
//
// It hides only the names it was made through, and any created later. If blocking a username also
// removed someone's real name from search, then blocking and looking for what disappeared would
// unmask them. The same goes for blocking a real name and watching the nearby list.

/** SQL for "there is a block, in either direction, between this account and the alias `al`". */
export const blockedWith = (db: Db, accountId: string) => db`
  exists (select 1 from identity.blocks b
    where (b.blocker_id = ${accountId} and b.blocked_id = al.account_id)
       or (b.blocked_id = ${accountId} and b.blocker_id = al.account_id))`;

/** SQL for "the alias `al` must not be shown to this account". */
export const hiddenFrom = (db: Db, accountId: string) => db`
  exists (select 1 from identity.blocks b
    where ((b.blocker_id = ${accountId} and b.blocked_id = al.account_id)
        or (b.blocked_id = ${accountId} and b.blocker_id = al.account_id))
      and (al.created_at > b.created_at or exists (
        select 1 from identity.block_aliases x
        where x.blocker_id = b.blocker_id and x.blocked_id = b.blocked_id and x.alias_id = al.id)))`;

/** Blocks someone. `names` are the aliases, on both sides, that the two know each other by. */
export async function block(tx: Db, accountId: string, theirAccount: string, names: string[]): Promise<void> {
  await tx`insert into identity.blocks (blocker_id, blocked_id) values (${accountId}, ${theirAccount}) on conflict do nothing`;
  await tx`
    insert into identity.block_aliases (blocker_id, blocked_id, alias_id)
    select ${accountId}, ${theirAccount}, id from identity.aliases where id = any(${names}) on conflict do nothing`;
}

/**
 * The names that `viewer` already knows belong with this one, because `owner` revealed themselves.
 * Hiding them together gives nothing away.
 */
export async function namesKnownWith(db: Db, owner: string, viewer: string, name: string): Promise<string[]> {
  const revealed = await db<{ id: string }[]>`
    select al.id from identity.aliases al
    join chat.members m on m.alias_id = al.id and m.reveal = 'shown'
    join chat.members other on other.chat_id = m.chat_id and other.alias_id <> m.alias_id
    join identity.aliases seen_by on seen_by.id = other.alias_id and seen_by.account_id = ${viewer}
    where al.account_id = ${owner}`;
  if (revealed.length === 0) return [name];
  const profile = await db<{ id: string }[]>`select id from identity.aliases where account_id = ${owner} and kind = 'profile'`;
  const known = [...revealed, ...profile].map((r) => r.id);
  return known.includes(name) ? known : [name];
}
