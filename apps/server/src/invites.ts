import { randomBytes } from "node:crypto";
import { createOneOffAlias, hash, normalisePhone } from "./accounts.ts";
import type { Chats } from "./chats.ts";
import { config, rules } from "./config.ts";
import type { Db, Sql } from "./db.ts";
import { UserError } from "./errors.ts";
import type { Hub } from "./hub.ts";
import { withinLimit } from "./limits.ts";
import { screen } from "./screen.ts";

interface InviteRow {
  id: string;
  token: string;
  sender_account_id: string;
  sender_alias_id: string;
  sender_alias_name: string;
  recipient_phone_hmac: Buffer;
  opening_text: string;
  claimed_by_account_id: string | null;
  claimed_chat_id: string | null;
  claimed_at: Date | null;
}

export class Invites {
  #sql: Sql;
  #hub: Hub;
  #chats: Chats;

  constructor(sql: Sql, hub: Hub, chats: Chats) {
    this.#sql = sql;
    this.#hub = hub;
    this.#chats = chats;
  }

  /** Creates a pending anonymous opening message for an unregistered phone number, or opens a chat if already joined. */
  async create(
    senderAccountId: string,
    rawPhone: string,
    text: string,
  ): Promise<{ status: "opened"; chatId: string; sent: boolean } | { status: "invited"; token: string; senderName: string; nudged: boolean }> {
    const phone = normalisePhone(rawPhone);
    screen(text);
    const phoneHmac = hash("phone", phone);

    const [registered] = await this.#sql<{ account_id: string; profile_alias_id: string | null }[]>`
      select a.id as account_id, al.id as profile_alias_id
      from identity.accounts a
      left join identity.aliases al on al.account_id = a.id and al.kind = 'profile'
      where a.phone_hmac = ${phoneHmac}`;

    if (registered?.account_id === senderAccountId) {
      throw new UserError(422, "self_invite", "That's your own phone number.");
    }
    if (registered?.profile_alias_id) {
      const opened = await this.#chats.openFromSearch(senderAccountId, registered.profile_alias_id, text);
      return { status: "opened", ...opened };
    }

    const created = await this.#sql.begin(async (tx) => {
      const [existing] = await tx<{ id: string; token: string; alias_name: string }[]>`
        select i.id, i.token, al.name as alias_name
        from identity.invites i
        join identity.aliases al on al.id = i.sender_alias_id
        where i.sender_account_id = ${senderAccountId}
          and i.recipient_phone_hmac = ${phoneHmac}
          and i.claimed_at is null
        limit 1`;
      if (existing) {
        await tx`update identity.invites set opening_text = ${text} where id = ${existing.id}`;
        return { token: existing.token, senderName: existing.alias_name, isNew: false };
      }

      if (!(await withinLimit(tx, senderAccountId, "opening:search", rules.searchRequestsPerDay, 24))) {
        throw new UserError(429, "too_many_openings", "You've reached today's limit for messaging new people. Try again tomorrow.");
      }

      const alias = await createOneOffAlias(tx, senderAccountId);
      const token = randomBytes(9).toString("base64url");
      await tx`
        insert into identity.invites (token, sender_account_id, sender_alias_id, recipient_phone_hmac, opening_text)
        values (${token}, ${senderAccountId}, ${alias.id}, ${phoneHmac}, ${text})`;
      return { token, senderName: alias.name, isNew: true };
    });

    const nudged = created.isNew
      ? await this.#maybeSendWhatsAppNudge(phone, phoneHmac, created.token, created.senderName)
      : false;
    return { status: "invited", token: created.token, senderName: created.senderName, nudged };
  }

  /** Safe public metadata for an invite link before sign-in (never reveals the opening message). */
  async preview(token: string): Promise<{ exists: boolean; claimed: boolean; senderName: string | null }> {
    const [row] = await this.#sql<{ alias_name: string; claimed: boolean }[]>`
      select al.name as alias_name, i.claimed_at is not null as claimed
      from identity.invites i
      join identity.aliases al on al.id = i.sender_alias_id
      where i.token = ${token}`;
    return {
      exists: Boolean(row),
      claimed: Boolean(row?.claimed),
      senderName: row?.alias_name ?? null,
    };
  }

  /** Marks a phone number as opted out of Touch Grass WhatsApp nudges via opaque token. */
  async optOut(optoutToken: string): Promise<boolean> {
    const rows = await this.#sql`
      update identity.nudge_limits set opted_out = true where optout_token = ${optoutToken} returning 1`;
    return rows.length > 0;
  }

  /** Materializes any unclaimed invites targeting this newly registered / logged-in account's phone number. */
  async claimForAccount(accountId: string): Promise<void> {
    const delivered = await this.#sql.begin(async (tx) => {
      const [info] = await tx<{ phone_hmac: Buffer; profile_alias_id: string | null }[]>`
        select a.phone_hmac, al.id as profile_alias_id
        from identity.accounts a
        left join identity.aliases al on al.account_id = a.id and al.kind = 'profile'
        where a.id = ${accountId}`;
      if (!info?.profile_alias_id) return [] as { senderAccountId: string; blocked: boolean }[];

      const pending = await tx<InviteRow[]>`
        select i.*, al.name as sender_alias_name
        from identity.invites i
        join identity.aliases al on al.id = i.sender_alias_id
        where i.recipient_phone_hmac = ${info.phone_hmac}
          and i.claimed_at is null
          and i.sender_account_id <> ${accountId}
        for update of i skip locked`;

      const events: { senderAccountId: string; blocked: boolean }[] = [];
      for (const inv of pending) {
        const res = await this.#materialize(tx, inv, accountId, info.profile_alias_id);
        events.push({ senderAccountId: inv.sender_account_id, blocked: res.blocked });
      }
      return events;
    });

    if (delivered.length > 0) {
      if (delivered.some((d) => !d.blocked)) this.#hub.send(accountId, { type: "chats" });
      for (const d of delivered) this.#hub.send(d.senderAccountId, { type: "chats" });
    }
  }

  /** Claims a specific invite link after sign-in + onboarding and returns the resulting chat ID. */
  async claimByToken(accountId: string, token: string): Promise<{ self: boolean; chatId: string | null }> {
    const result = await this.#sql.begin(async (tx) => {
      const [profile] = await tx<{ id: string }[]>`
        select id from identity.aliases where account_id = ${accountId} and kind = 'profile'`;
      if (!profile) throw new UserError(403, "not_ready", "Finish setting up your profile first.");

      const [inv] = await tx<InviteRow[]>`
        select i.*, al.name as sender_alias_name
        from identity.invites i
        join identity.aliases al on al.id = i.sender_alias_id
        where i.token = ${token}
        for update of i`;
      if (!inv) throw new UserError(404, "invite_gone", "This invite link isn't active or couldn't be found.");
      if (inv.sender_account_id === accountId) return { self: true, chatId: null, notifySender: null as string | null };
      if (inv.claimed_by_account_id === accountId && inv.claimed_chat_id) {
        return { self: false, chatId: inv.claimed_chat_id, notifySender: null as string | null };
      }
      if (inv.claimed_at) throw new UserError(404, "invite_gone", "This invite link has already been opened.");

      const res = await this.#materialize(tx, inv, accountId, profile.id);
      return { self: false, chatId: res.chatId, notifySender: inv.sender_account_id, notifyRecipient: !res.blocked };
    });

    if (result.notifySender) this.#hub.send(result.notifySender, { type: "chats" });
    if ("notifyRecipient" in result && result.notifyRecipient) this.#hub.send(accountId, { type: "chats" });
    return { self: result.self, chatId: result.chatId };
  }

  async #maybeSendWhatsAppNudge(phone: string, phoneHmac: Buffer, token: string, senderName: string): Promise<boolean> {
    if (!config.evolutionUrl || !config.evolutionKey) return false;
    const optoutToken = randomBytes(9).toString("base64url");
    const [slot] = await this.#sql<{ optout_token: string }[]>`
      insert into identity.nudge_limits (phone_hmac, optout_token, last_nudged_at)
      values (${phoneHmac}, ${optoutToken}, now())
      on conflict (phone_hmac) do update set last_nudged_at = now()
      where not identity.nudge_limits.opted_out
        and (identity.nudge_limits.last_nudged_at is null
          or identity.nudge_limits.last_nudged_at < now() - interval '30 days')
      returning optout_token`;
    if (!slot) return false;

    const text = [
      `Someone who knows you left an anonymous 1-message hello on Touch Grass (as ${senderName}).`,
      "",
      "Open to read or reply silently (they will never know if you ignore it):",
      `${config.publicWebUrl}/#/i/${token}`,
      "",
      `Stop messages from Touch Grass: ${config.publicWebUrl}/#/stop/${slot.optout_token}`,
    ].join("\n");

    try {
      const res = await fetch(`${config.evolutionUrl}/send/text`, {
        method: "POST",
        headers: { apikey: config.evolutionKey, "content-type": "application/json" },
        body: JSON.stringify({ number: phone.replace(/^\+/, ""), text }),
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) {
        await this.#sql`update identity.nudge_limits set last_nudged_at = null where phone_hmac = ${phoneHmac}`;
        console.error(`Evolution nudge failed with HTTP ${res.status}`);
        return false;
      }
      return true;
    } catch {
      await this.#sql`update identity.nudge_limits set last_nudged_at = null where phone_hmac = ${phoneHmac}`;
      console.error("Evolution nudge request failed");
      return false;
    }
  }

  async #materialize(
    tx: Db,
    inv: InviteRow,
    recipientAccountId: string,
    recipientProfileAliasId: string,
  ): Promise<{ chatId: string; blocked: boolean }> {
    const [blockRow] = await tx`
      select 1 from identity.blocks
      where (blocker_id = ${inv.sender_account_id} and blocked_id = ${recipientAccountId})
         or (blocker_id = ${recipientAccountId} and blocked_id = ${inv.sender_account_id})
      limit 1`;
    const blocked = Boolean(blockRow);
    const keyBase = `search:${hash("pair", `${inv.sender_account_id}:${recipientProfileAliasId}`).toString("base64url")}`;
    const keys: [string, string] = [keyBase, `${keyBase}:b`];

    const [existing] = await tx<{ id: string }[]>`
      select id from chat.chats where pair_key = any(${keys}) order by created_at limit 1`;

    let chatId = existing?.id;
    if (!chatId) {
      const [created] = await tx<{ id: string }[]>`
        insert into chat.chats (pair_key, kind, last_seq)
        values (${keys[blocked ? 1 : 0]}, 'search', 1)
        on conflict (pair_key) do nothing returning id`;
      chatId = created?.id;
      if (chatId) {
        await tx`
          insert into chat.members (chat_id, alias_id, display_name, is_sender, hidden) values
            (${chatId}, ${inv.sender_alias_id}, ${inv.sender_alias_name}, true, false),
            (${chatId}, ${recipientProfileAliasId}, ${null}, false, ${blocked})`;
        await tx`
          insert into chat.messages (chat_id, alias_id, seq, body, withheld)
          values (${chatId}, ${inv.sender_alias_id}, 1, ${inviteText(inv.opening_text)}, ${blocked})`;
      } else {
        const [fallback] = await tx<{ id: string }[]>`
          select id from chat.chats where pair_key = any(${keys}) order by created_at limit 1`;
        chatId = fallback!.id;
      }
    }

    await tx`
      update identity.invites
      set claimed_by_account_id = ${recipientAccountId}, claimed_chat_id = ${chatId}, claimed_at = now()
      where id = ${inv.id}`;

    return { chatId, blocked };
  }
}

const inviteText = (text: string) => text;
