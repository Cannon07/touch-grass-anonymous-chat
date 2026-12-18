import type { AdminChatMessage, AdminChatSummary, Chat, Message, ReportReason } from "@touch-grass/shared";
import { createOneOffAlias, currentAlias, hash } from "./accounts.ts";
import { block, blockedWith, namesKnownWith } from "./blocks.ts";
import { rules } from "./config.ts";
import type { Db, Sql } from "./db.ts";
import { UserError } from "./errors.ts";
import type { Hub } from "./hub.ts";
import { withinLimit } from "./limits.ts";
import { requireNearby } from "./nearby.ts";
import { realPerson } from "./profiles.ts";
import { screen } from "./screen.ts";
import { requireFound } from "./search.ts";

interface Side {
  state: "requested" | "ignored" | "accepted";
  my_alias: string;
  i_wrote_first: boolean;
  their_alias: string;
  their_account: string;
  /** Either person has blocked the other, possibly through a different username. */
  blocked: boolean;
  kind: "nearby" | "search";
  my_kind: "nearby" | "search" | "profile";
  their_kind: "nearby" | "search" | "profile";
  my_reveal: "none" | "shown" | "withheld";
  their_reveal: "none" | "shown" | "withheld";
  my_offer: Offer;
  their_offer: Offer;
}

type Offer = "none" | "open" | "withheld" | "closed";

/** Where a person was found, for blocking and reporting them outside a chat. */
export type Where = "nearby" | "people";

/** Called after something reaches a person, so the fake users can answer. */
export type Delivered = (chatId: string, toAccount: string) => void;

export class Chats {
  onDelivered: Delivered = () => {};
  onOffered: Delivered = () => {};
  #sql: Sql;
  #hub: Hub;

  constructor(sql: Sql, hub: Hub) {
    this.#sql = sql;
    this.#hub = hub;
  }

  /** The caller's view of a chat. Chats they aren't in, or have blocked, don't exist as far as they can tell. */
  async #side(db: Db, chatId: string, accountId: string, lock = false): Promise<Side> {
    const [side] = await db<Side[]>`
      select c.state, c.kind, mine.alias_id as my_alias, mine.is_sender as i_wrote_first,
        theirs.alias_id as their_alias, al.account_id as their_account,
        me.kind as my_kind, al.kind as their_kind,
        mine.reveal as my_reveal, theirs.reveal as their_reveal, mine.offer as my_offer, theirs.offer as their_offer,
        ${blockedWith(db, accountId)} as blocked
      from chat.chats c
      join chat.members mine on mine.chat_id = c.id and not mine.hidden
      join identity.aliases me on me.id = mine.alias_id and me.account_id = ${accountId}
      join chat.members theirs on theirs.chat_id = c.id and theirs.alias_id <> mine.alias_id
      join identity.aliases al on al.id = theirs.alias_id
      where c.id = ${chatId} ${lock ? db`for update of c` : db``}`;
    if (!side) throw new UserError(404, "no_chat", "This chat is no longer available.");
    return side;
  }

  async list(accountId: string): Promise<Chat[]> {
    const rows = await this.#sql<
      {
        id: string; kind: Chat["kind"]; state: Side["state"]; first: boolean; username: string | null; you_are: string | null;
        my_name: string | null; i_am_profile: boolean; my_reveal: string; my_offer: Offer; their_offer: Offer;
        known: boolean; real_name: string; about: string; photo: Buffer | null; body: string; at: Date; unread: number;
      }[]
    >`
      select c.id, c.kind, c.state, mine.is_sender as first, theirs.display_name as username, mine.display_name as you_are,
        mine.reveal as my_reveal, mine.offer as my_offer, theirs.offer as their_offer,
        me.kind = 'profile' as i_am_profile, my_profile.real_name as my_name,
        known.yes as known, pr.real_name, pr.about, pr.photo,
        last.body, last.created_at as at,
        (select count(*)::int from chat.messages m
          where m.chat_id = c.id and m.seq > mine.last_read_seq and m.alias_id <> mine.alias_id and not m.withheld) as unread
      from identity.aliases me
      join chat.members mine on mine.alias_id = me.id and not mine.hidden
      join chat.chats c on c.id = mine.chat_id
      join chat.members theirs on theirs.chat_id = c.id and theirs.alias_id <> mine.alias_id
      join identity.aliases them on them.id = theirs.alias_id
      cross join lateral (select them.kind = 'profile' or theirs.reveal = 'shown' as yes) known
      -- Joined only when the caller may know the name, so it can't slip out further down.
      left join identity.profiles pr on pr.account_id = them.account_id and known.yes
      left join identity.profiles my_profile on my_profile.account_id = ${accountId}
      join lateral (
        select body, created_at from chat.messages m
        where m.chat_id = c.id and (m.alias_id = mine.alias_id or not m.withheld)
        order by seq desc limit 1) last on true
      where me.account_id = ${accountId} and not (c.state = 'ignored' and not mine.is_sender)
      order by last.created_at desc`;
    return rows.map((r) => {
      const youAreKnown = r.i_am_profile || r.my_reveal !== "none";
      const offer = r.my_offer === "open" || r.my_offer === "withheld" ? "mine" : r.their_offer === "open" ? "theirs" : null;
      return {
        id: r.id,
        kind: r.kind,
        username: r.username,
        person: r.known ? realPerson(r) : null,
        youAre: (r.i_am_profile ? r.my_name : r.you_are)!,
        youAreKnown,
        offer,
        canOffer: r.kind === "nearby" && r.state === "accepted" && r.my_offer === "none" && !offer && !youAreKnown && !r.known,
        state: r.state === "accepted" ? "open" : r.first ? "sent" : "request",
        lastText: r.body,
        lastAt: r.at.toISOString(),
        unread: r.unread,
      };
    });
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

  /** Sends the one opening message to someone in Nearby. The initiator stays anonymous with a generated alias. */
  open(accountId: string, toAliasId: string, text: string): Promise<{ chatId: string; sent: boolean }> {
    return this.#open(accountId, text, async (tx) => {
      const them = await requireNearby(tx, accountId, toAliasId);
      const key = `search:${hash("pair", `${accountId}:${them.id}`).toString("base64url")}`;
      return {
        kind: "nearby", toAccount: them.account_id, blocked: them.blocked,
        keys: [key, `${key}:b`],
        limit: rules.openingsPerDay,
        sender: () => createOneOffAlias(tx, accountId), recipient: { id: them.id, name: null },
      };
    });
  }

  /** The same, for someone found by real name, contacts, or shareable link. */
  openFromSearch(accountId: string, toId: string, text: string): Promise<{ chatId: string; sent: boolean }> {
    return this.#open(accountId, text, async (tx) => {
      const them = await requireFound(tx, accountId, toId);
      // Hashed, because the chat schema must not hold account IDs.
      const key = `search:${hash("pair", `${accountId}:${toId}`).toString("base64url")}`;
      return {
        kind: "search", toAccount: them.account_id, blocked: them.blocked,
        keys: [key, `${key}:b`],
        limit: rules.searchRequestsPerDay,
        sender: () => createOneOffAlias(tx, accountId), recipient: { id: them.id, name: null },
      };
    });
  }

  async #open(
    accountId: string, text: string,
    find: (tx: Db) => Promise<{
      kind: Chat["kind"]; toAccount: string; blocked: boolean; keys: [normal: string, blocked: string]; limit: number;
      sender: () => Promise<{ id: string; name: string }>; recipient: { id: string; name: string | null };
    }>,
  ): Promise<{ chatId: string; sent: boolean }> {
    screen(text);
    const result = await this.#sql.begin(async (tx) => {
      const { kind, toAccount, blocked, keys, limit, sender, recipient } = await find(tx);
      const existing = async () => {
        // Writing to someone whose request you ignored brings the request back.
        await tx`update chat.chats c set state = 'requested' where pair_key = ${keys[0]} and state = 'ignored'
          and exists (select 1 from chat.members m join identity.aliases al on al.id = m.alias_id
            where m.chat_id = c.id and al.account_id = ${accountId} and not m.is_sender)`;
        const [chat] = await tx<{ id: string }[]>`select id from chat.chats where pair_key = any(${keys}) order by created_at limit 1`;
        return chat && { chatId: chat.id, sent: false, deliver: false, toAccount };
      };
      const before = await existing();
      if (before) return before;
      const [created] = await tx<{ id: string }[]>`
        insert into chat.chats (pair_key, kind) values (${keys[blocked ? 1 : 0]}, ${kind}) on conflict (pair_key) do nothing returning id`;
      if (!created) return (await existing())!;
      if (!(await withinLimit(tx, accountId, `opening:${kind}`, limit, 24))) {
        throw new UserError(429, "too_many_openings", kind === "search"
          ? "You've written to as many people from search as you can today. Try again tomorrow."
          : "You've started as many new chats as you can today. Try again tomorrow.");
      }
      const me = await sender();
      await tx`insert into chat.members (chat_id, alias_id, display_name, is_sender, hidden) values
        (${created.id}, ${me.id}, ${me.name}, true, false), (${created.id}, ${recipient.id}, ${recipient.name}, false, ${blocked})`;
      await this.#append(tx, created.id, me.id, text, blocked);
      return { chatId: created.id, sent: true, deliver: !blocked, toAccount };
    });
    if (result.sent) this.#hub.send(accountId, { type: "chats" });
    if (result.deliver) this.#deliver(result.chatId, result.toAccount, { type: "chats" });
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

  /**
   * Shows the other person who you are, in this chat only. It can't be undone. If they offered to
   * swap names, this takes them up on it.
   */
  async reveal(accountId: string, chatId: string): Promise<void> {
    await this.#change(accountId, chatId, async (tx, side) => {
      await this.#requireOpenAndVerified(tx, accountId, side);
      if (this.#known(side)) return;
      await this.#setMember(tx, chatId, side.my_alias, { reveal: side.blocked ? "withheld" : "shown", offer: side.my_offer === "none" ? "none" : "closed" });
      if (side.their_offer === "open" && !side.blocked) await this.#setMember(tx, chatId, side.their_alias, { reveal: "shown", offer: "closed" });
    });
  }

  /** Accepts an offer to swap. Fails if the offer has gone, instead of quietly becoming a one-way reveal. */
  async swap(accountId: string, chatId: string): Promise<void> {
    await this.#change(accountId, chatId, async (tx, side) => {
      await this.#requireOpenAndVerified(tx, accountId, side);
      if (side.their_offer !== "open" || side.blocked) throw new UserError(409, "no_offer", "This offer is no longer open.");
      await this.#setMember(tx, chatId, side.my_alias, { reveal: "shown", offer: side.my_offer === "none" ? "none" : "closed" });
      await this.#setMember(tx, chatId, side.their_alias, { reveal: "shown", offer: "closed" });
    });
  }

  /** Offers to swap names. Neither shows until the other person accepts. */
  async offer(accountId: string, chatId: string): Promise<void> {
    const side = await this.#change(accountId, chatId, async (tx, side) => {
      await this.#requireOpenAndVerified(tx, accountId, side);
      if (side.my_offer !== "none") throw new UserError(409, "offered", "You can only offer once in each chat.");
      if (side.kind === "search" || this.#known(side) || side.their_reveal === "shown") {
        throw new UserError(409, "known", "One of you is already known here, so there's nothing to swap.");
      }
      if (side.their_offer === "open") throw new UserError(409, "their_offer", "They've already offered to swap. You can accept that.");
      await this.#setMember(tx, chatId, side.my_alias, { reveal: side.my_reveal, offer: side.blocked ? "withheld" : "open" });
    });
    if (!side.blocked) this.onOffered(chatId, side.their_account);
  }

  async withdrawOffer(accountId: string, chatId: string): Promise<void> {
    await this.#change(accountId, chatId, async (tx, side) => {
      if (side.my_offer === "open" || side.my_offer === "withheld") {
        await this.#setMember(tx, chatId, side.my_alias, { reveal: side.my_reveal, offer: "closed" });
      }
    });
  }

  #known = (side: Side) => side.my_kind === "profile" || side.my_reveal !== "none";

  async #requireOpenAndVerified(tx: Db, accountId: string, side: Side): Promise<void> {
    if (side.state !== "accepted") throw new UserError(409, "waiting", "You can do this once the chat has been accepted.");
    const [verified] = await tx`select 1 from identity.profiles where account_id = ${accountId} and state = 'verified'`;
    if (!verified) throw new UserError(403, "not_verified", "Verify your name first. You can do that under You.");
  }

  async #setMember(tx: Db, chatId: string, aliasId: string, to: { reveal: Side["my_reveal"]; offer: Offer }): Promise<void> {
    await tx`update chat.members set reveal = ${to.reveal}, offer = ${to.offer} where chat_id = ${chatId} and alias_id = ${aliasId}`;
  }

  /** Makes a change both people should see, unless there's a block between them. */
  async #change(accountId: string, chatId: string, change: (tx: Db, side: Side) => Promise<void>): Promise<Side> {
    const side = await this.#sql.begin(async (tx) => {
      const side = await this.#side(tx, chatId, accountId, true);
      await change(tx, side);
      return side;
    });
    this.#hub.send(accountId, { type: "chats" });
    if (!side.blocked) this.#hub.send(side.their_account, { type: "chats" });
    return side;
  }

  async #block(tx: Db, accountId: string, theirAccount: string, theirName: string, myName: string | null): Promise<void> {
    await block(tx, accountId, theirAccount, [
      ...await namesKnownWith(tx, theirAccount, accountId, theirName),
      ...(myName ? await namesKnownWith(tx, accountId, theirAccount, myName) : []),
    ]);
  }

  /** Blocks the person behind a chat and hides this chat. Their other chats go quiet: see blocks.ts. */
  async blockFromChat(accountId: string, chatId: string): Promise<void> {
    await this.#sql.begin(async (tx) => {
      const side = await this.#side(tx, chatId, accountId);
      await this.#block(tx, accountId, side.their_account, side.their_alias, side.my_alias);
      await tx`update chat.members set hidden = true where chat_id = ${chatId} and alias_id = ${side.my_alias}`;
    });
    this.#hub.send(accountId, { type: "removed", chatId });
  }

  #find = (db: Db, accountId: string, where: Where, id: string): Promise<{ id: string; account_id: string }> =>
    where === "nearby" ? requireNearby(db, accountId, id) : requireFound(db, accountId, id);

  /** Blocks someone from the nearby list or from search results, and hides chats under that name. */
  async blockFound(accountId: string, where: Where, id: string): Promise<void> {
    await this.#sql.begin(async (tx) => {
      const person = await this.#find(tx, accountId, where, id);
      await this.#block(tx, accountId, person.account_id, id, where === "nearby" ? (await currentAlias(tx, accountId)).id : null);
      await tx`
        update chat.members mine set hidden = true from identity.aliases al, chat.members theirs
        where al.id = mine.alias_id and al.account_id = ${accountId}
          and theirs.chat_id = mine.chat_id and theirs.alias_id = ${id}`;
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

  async reportFound(accountId: string, where: Where, id: string, reason: ReportReason, note: string): Promise<void> {
    const me = await currentAlias(this.#sql, accountId);
    // For someone found by name, the report points at their profile and leaves the name out of this schema.
    const evidence = where === "nearby"
      ? await requireNearby(this.#sql, accountId, id).then((p) => [{ from: "reported", profile: true, about: p.about }])
      : await requireFound(this.#sql, accountId, id).then((p) => [{ from: "reported", profile: true, about: p.about }]);
    await this.#sql`
      insert into chat.reports (reporter_alias_id, reported_alias_id, reason, note, evidence)
      values (${me.id}, ${id}, ${reason}, ${note}, ${this.#sql.json(evidence)})`;
  }

  /** Admin view: lists recent chats across the platform with participant labels and latest message. */
  async adminListChats(): Promise<AdminChatSummary[]> {
    const rows = await this.#sql<
      {
        id: string;
        kind: "nearby" | "search";
        state: "requested" | "ignored" | "accepted";
        sender_name: string | null;
        sender_alias: string | null;
        recipient_name: string | null;
        recipient_alias: string | null;
        message_count: number;
        last_text: string;
        last_at: Date;
      }[]
    >`
      select c.id, c.kind, c.state,
        sp.real_name as sender_name, coalesce(sm.display_name, sal.name) as sender_alias,
        rp.real_name as recipient_name, coalesce(rm.display_name, ral.name) as recipient_alias,
        (select count(*)::int from chat.messages m where m.chat_id = c.id) as message_count,
        coalesce(last.body, '') as last_text,
        coalesce(last.created_at, c.created_at) as last_at
      from chat.chats c
      join chat.members sm on sm.chat_id = c.id and sm.is_sender
      join identity.aliases sal on sal.id = sm.alias_id
      left join identity.profiles sp on sp.account_id = sal.account_id
      join chat.members rm on rm.chat_id = c.id and not rm.is_sender
      join identity.aliases ral on ral.id = rm.alias_id
      left join identity.profiles rp on rp.account_id = ral.account_id
      left join lateral (
        select body, created_at from chat.messages m where m.chat_id = c.id order by seq desc limit 1
      ) last on true
      order by last_at desc
      limit 100`;

    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      state: r.state,
      senderLabel: r.sender_name ? `${r.sender_name} (${r.sender_alias ?? "anon"})` : (r.sender_alias ?? "Anonymous"),
      recipientLabel: r.recipient_name ?? r.recipient_alias ?? "User",
      messageCount: r.message_count,
      lastText: r.last_text,
      lastAt: r.last_at.toISOString(),
    }));
  }

  /** Admin view: returns the full ordered transcript for any ongoing chat. */
  async adminMessages(chatId: string): Promise<AdminChatMessage[]> {
    const [exists] = await this.#sql`select 1 from chat.chats where id = ${chatId}`;
    if (!exists) throw new UserError(404, "no_chat", "Chat not found.");
    const rows = await this.#sql<
      {
        id: string;
        real_name: string | null;
        alias_name: string | null;
        is_sender: boolean;
        body: string;
        withheld: boolean;
        created_at: Date;
      }[]
    >`
      select m.id, pr.real_name, coalesce(mem.display_name, al.name) as alias_name,
        coalesce(mem.is_sender, false) as is_sender, m.body, m.withheld, m.created_at
      from chat.messages m
      join identity.aliases al on al.id = m.alias_id
      left join chat.members mem on mem.chat_id = m.chat_id and mem.alias_id = m.alias_id
      left join identity.profiles pr on pr.account_id = al.account_id
      where m.chat_id = ${chatId}
      order by m.seq asc
      limit 500`;

    return rows.map((r) => ({
      id: r.id,
      senderLabel: r.real_name
        ? `${r.real_name}${r.is_sender && r.alias_name ? ` (${r.alias_name})` : ""}`
        : (r.alias_name ?? "Anonymous"),
      text: r.body,
      withheld: r.withheld,
      at: r.created_at.toISOString(),
    }));
  }
}
