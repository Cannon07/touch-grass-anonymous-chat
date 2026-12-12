import type { Chat, Message, ReportReason } from "@touch-grass/shared";
import { currentAlias } from "./accounts.ts";
import { rules } from "./config.ts";
import type { Db, Sql } from "./db.ts";
import { UserError } from "./errors.ts";
import type { Hub } from "./hub.ts";
import { withinLimit } from "./limits.ts";
import { requireNearby } from "./nearby.ts";
import { screen } from "./screen.ts";

interface Side {
  state: "requested" | "ignored" | "accepted";
  my_alias: string;
  i_wrote_first: boolean;
  their_alias: string;
  their_account: string;
  /** Either person has blocked the other, possibly through a different username. */
  blocked: boolean;
}

/** Called after something reaches a person, so the fake users can answer. */
export type Delivered = (chatId: string, toAccount: string) => void;

export class Chats {
  onDelivered: Delivered = () => {};
  #sql: Sql;
  #hub: Hub;

  constructor(sql: Sql, hub: Hub) {
    this.#sql = sql;
    this.#hub = hub;
  }

  /** The caller's view of a chat. Chats they aren't in, or have blocked, don't exist as far as they can tell. */
  async #side(db: Db, chatId: string, accountId: string, lock = false): Promise<Side> {
    const [side] = await db<Side[]>`
      select c.state, mine.alias_id as my_alias, mine.is_sender as i_wrote_first,
        theirs.alias_id as their_alias, them.account_id as their_account,
        exists (
          select 1 from identity.blocks b
          where (b.blocker_id = ${accountId} and b.blocked_id = them.account_id)
             or (b.blocked_id = ${accountId} and b.blocker_id = them.account_id)) as blocked
      from chat.chats c
      join chat.members mine on mine.chat_id = c.id and not mine.hidden
      join identity.aliases me on me.id = mine.alias_id and me.account_id = ${accountId}
      join chat.members theirs on theirs.chat_id = c.id and theirs.alias_id <> mine.alias_id
      join identity.aliases them on them.id = theirs.alias_id
      where c.id = ${chatId} ${lock ? db`for update of c` : db``}`;
    if (!side) throw new UserError(404, "no_chat", "This chat is no longer available.");
    return side;
  }

  async list(accountId: string): Promise<Chat[]> {
    const rows = await this.#sql<
      { id: string; state: Side["state"]; first: boolean; name: string; you_are: string; body: string; at: Date; unread: number }[]
    >`
      select c.id, c.state, mine.is_sender as first, theirs.display_name as name, mine.display_name as you_are,
        last.body, last.created_at as at,
        (select count(*)::int from chat.messages m
          where m.chat_id = c.id and m.seq > mine.last_read_seq and m.alias_id <> mine.alias_id and not m.withheld) as unread
      from identity.aliases me
      join chat.members mine on mine.alias_id = me.id and not mine.hidden
      join chat.chats c on c.id = mine.chat_id
      join chat.members theirs on theirs.chat_id = c.id and theirs.alias_id <> mine.alias_id
      join lateral (
        select body, created_at from chat.messages m
        where m.chat_id = c.id and (m.alias_id = mine.alias_id or not m.withheld)
        order by seq desc limit 1) last on true
      where me.account_id = ${accountId} and not (c.state = 'ignored' and not mine.is_sender)
      order by last.created_at desc`;
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      youAre: r.you_are,
      state: r.state === "accepted" ? "open" : r.first ? "sent" : "request",
      lastText: r.body,
      lastAt: r.at.toISOString(),
      unread: r.unread,
    }));
  }

  async messages(accountId: string, chatId: string): Promise<Message[]> {
    const side = await this.#side(this.#sql, chatId, accountId);
    const rows = await this.#sql<{ id: string; alias_id: string; body: string; created_at: Date }[]>`
      select * from (
        select id, alias_id, body, created_at, seq from chat.messages
        where chat_id = ${chatId} and (alias_id = ${side.my_alias} or not withheld)
        order by seq desc limit 500) recent
      order by seq`;
    return rows.map((r) => ({ id: r.id, mine: r.alias_id === side.my_alias, text: r.body, at: r.created_at.toISOString() }));
  }

  async markRead(accountId: string, chatId: string): Promise<void> {
    const side = await this.#side(this.#sql, chatId, accountId);
    await this.#sql`
      update chat.members set last_read_seq = (select last_seq from chat.chats where id = ${chatId})
      where chat_id = ${chatId} and alias_id = ${side.my_alias}`;
  }

  async #append(tx: Db, chatId: string, aliasId: string, text: string, withheld: boolean): Promise<Message> {
    const [row] = await tx<{ id: string; created_at: Date }[]>`
      with next as (update chat.chats set last_seq = last_seq + 1 where id = ${chatId} returning last_seq)
      insert into chat.messages (chat_id, alias_id, seq, body, withheld)
      select ${chatId}, ${aliasId}, last_seq, ${text}, ${withheld} from next returning id, created_at`;
    return { id: row!.id, mine: true, text, at: row!.created_at.toISOString() };
  }

  /** Sends the one opening message. If these two usernames already have a chat, returns that instead. */
  async open(accountId: string, toAliasId: string, text: string): Promise<{ chatId: string; sent: boolean }> {
    screen(text);
    const result = await this.#sql.begin(async (tx) => {
      const me = await currentAlias(tx, accountId);
      const them = await requireNearby(tx, accountId, toAliasId);
      const pair = [me.id, them.id].sort().join(":");
      const [created] = await tx<{ id: string }[]>`
        insert into chat.chats (pair_key) values (${pair}) on conflict (pair_key) do nothing returning id`;
      if (!created) {
        // Writing to someone whose request you ignored brings the request back.
        await tx`update chat.chats set state = 'requested' where pair_key = ${pair} and state = 'ignored'
          and exists (select 1 from chat.members where chat_id = chats.id and alias_id = ${me.id} and not is_sender)`;
        const [existing] = await tx<{ id: string }[]>`select id from chat.chats where pair_key = ${pair}`;
        return { chatId: existing!.id, sent: false, to: them.account_id };
      }
      if (!(await withinLimit(tx, accountId, "opening", rules.openingsPerDay, 24))) {
        throw new UserError(429, "too_many_openings", "You've started as many new chats as you can today. Try again tomorrow.");
      }
      await tx`insert into chat.members (chat_id, alias_id, display_name, is_sender) values
        (${created.id}, ${me.id}, ${me.name}, true), (${created.id}, ${them.id}, ${them.name}, false)`;
      await this.#append(tx, created.id, me.id, text, false);
      return { chatId: created.id, sent: true, to: them.account_id };
    });
    if (result.sent) {
      this.#hub.send(accountId, { type: "chats" });
      this.#deliver(result.chatId, result.to, { type: "chats" });
    }
    return { chatId: result.chatId, sent: result.sent };
  }

  async send(accountId: string, chatId: string, text: string): Promise<Message> {
    const { message, side } = await this.#sql.begin(async (tx) => {
      const side = await this.#side(tx, chatId, accountId, true);
      if (side.state !== "accepted") {
        // "ignored" and "requested" have to read the same to the person who wrote first.
        throw new UserError(409, "waiting", side.i_wrote_first ? "You can write again once they accept." : "Accept the request to reply.");
      }
      return { side, message: await this.#append(tx, chatId, side.my_alias, text, side.blocked) };
    });
    this.#hub.send(accountId, { type: "message", chatId, message });
    if (!side.blocked) this.#deliver(chatId, side.their_account, { type: "message", chatId, message: { ...message, mine: false } });
    return message;
  }

  #deliver(chatId: string, toAccount: string, event: Parameters<Hub["send"]>[1]): void {
    this.#hub.send(toAccount, event);
    this.onDelivered(chatId, toAccount);
  }

  async answer(accountId: string, chatId: string, answer: "accept" | "ignore"): Promise<void> {
    const side = await this.#sql.begin(async (tx) => {
      const side = await this.#side(tx, chatId, accountId, true);
      if (side.i_wrote_first) throw new UserError(403, "not_yours", "Only the other person can accept this.");
      if (side.state !== "accepted") {
        await tx`update chat.chats set state = ${answer === "accept" ? "accepted" : "ignored"} where id = ${chatId}`;
      }
      return side;
    });
    this.#hub.send(accountId, { type: "chats" });
    if (answer === "accept" && !side.blocked) this.#hub.send(side.their_account, { type: "chats" });
  }

  /** Deletes a chat for both people. */
  async remove(accountId: string, chatId: string): Promise<void> {
    const side = await this.#sql.begin(async (tx) => {
      const side = await this.#side(tx, chatId, accountId, true);
      // Deleting an unanswered request would let its sender write a second opening message.
      if (side.state !== "accepted") throw new UserError(409, "waiting", "You can delete a chat once it's been accepted.");
      await tx`delete from chat.chats where id = ${chatId}`;
      return side;
    });
    this.#hub.send(accountId, { type: "removed", chatId });
    this.#hub.send(side.their_account, { type: "removed", chatId });
  }

  async #block(tx: Db, accountId: string, theirAccount: string): Promise<void> {
    await tx`insert into identity.blocks (blocker_id, blocked_id) values (${accountId}, ${theirAccount}) on conflict do nothing`;
  }

  /**
   * Blocks the person behind a chat and hides this chat. Other chats with the same person stay
   * listed but go quiet: removing them would reveal that those usernames belong together.
   */
  async blockFromChat(accountId: string, chatId: string): Promise<void> {
    await this.#sql.begin(async (tx) => {
      const side = await this.#side(tx, chatId, accountId);
      await this.#block(tx, accountId, side.their_account);
      await tx`update chat.members set hidden = true where chat_id = ${chatId} and alias_id = ${side.my_alias}`;
    });
    this.#hub.send(accountId, { type: "removed", chatId });
  }

  async blockFromList(accountId: string, aliasId: string): Promise<void> {
    const person = await requireNearby(this.#sql, accountId, aliasId);
    const me = await currentAlias(this.#sql, accountId);
    await this.#sql.begin(async (tx) => {
      await this.#block(tx, accountId, person.account_id);
      await tx`update chat.members set hidden = true
        where alias_id = ${me.id} and chat_id in (select chat_id from chat.members where alias_id = ${aliasId})`;
    });
    this.#hub.send(accountId, { type: "chats" });
  }

  async reportFromChat(accountId: string, chatId: string, reason: ReportReason, note: string): Promise<void> {
    const side = await this.#side(this.#sql, chatId, accountId);
    const messages = await this.messages(accountId, chatId);
    const evidence = messages.slice(-100).map((m) => ({ from: m.mine ? "reporter" : "reported", text: m.text, at: m.at }));
    await this.#sql`
      insert into chat.reports (chat_id, reporter_alias_id, reported_alias_id, reason, note, evidence)
      values (${chatId}, ${side.my_alias}, ${side.their_alias}, ${reason}, ${note}, ${this.#sql.json(evidence)})`;
  }

  async reportFromList(accountId: string, aliasId: string, reason: ReportReason, note: string): Promise<void> {
    const person = await requireNearby(this.#sql, accountId, aliasId);
    const me = await currentAlias(this.#sql, accountId);
    const evidence = [{ from: "reported", username: person.name, status: person.status }];
    await this.#sql`
      insert into chat.reports (reporter_alias_id, reported_alias_id, reason, note, evidence)
      values (${me.id}, ${aliasId}, ${reason}, ${note}, ${this.#sql.json(evidence)})`;
  }
}
