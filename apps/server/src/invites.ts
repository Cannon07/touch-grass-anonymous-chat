import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";
import { DEFAULT_NUDGE_TEMPLATE, DEFAULT_OTP_TEMPLATE, type AdminNudge, type AdminSettings } from "@touch-grass/shared";
import { createOneOffAlias, hash, normalisePhone } from "./accounts.ts";
import type { Chats } from "./chats.ts";
import { config, rules } from "./config.ts";
import type { Db, Sql } from "./db.ts";
import { UserError } from "./errors.ts";
import { sendEvolutionText } from "./evolution.ts";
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
  recipient_phone_enc: string | null;
  nudge_status: "pending" | "sent" | "rejected" | "skipped" | "failed";
  opening_text: string;
  claimed_by_account_id: string | null;
  claimed_chat_id: string | null;
  claimed_at: Date | null;
}

const encKey = () => createHmac("sha256", config.hashSecret).update("invite-phone-enc").digest();

function encryptPhone(phone: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encKey(), iv);
  const enc = Buffer.concat([cipher.update(phone, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${enc.toString("base64url")}`;
}

function decryptPhone(payload: string): string {
  const [ivB64, tagB64, dataB64] = payload.split(".");
  if (!ivB64 || !tagB64 || !dataB64) throw new Error("Invalid encrypted phone payload");
  const decipher = createDecipheriv("aes-256-gcm", encKey(), Buffer.from(ivB64, "base64url"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(dataB64, "base64url")), decipher.final()]).toString("utf8");
}

function maskPhone(phone: string): string {
  if (phone.length <= 6) return "Hidden";
  return `${phone.slice(0, 3)}${"*".repeat(Math.max(2, phone.length - 7))}${phone.slice(-4)}`;
}

function renderTemplate(template: string, vars: Record<string, string>): string {
  let out = template;
  for (const [k, v] of Object.entries(vars)) out = out.replaceAll(`{{${k}}}`, v);
  return out;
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

  /** Returns admin moderation settings, falling back to default templates when unset. */
  async getSettings(): Promise<AdminSettings> {
    const [row] = await this.#sql<{ auto_approve_nudges: boolean; nudge_template: string; otp_template: string }[]>`
      select auto_approve_nudges, nudge_template, otp_template
      from identity.admin_settings
      where id = 1`;
    return {
      autoApproveNudges: Boolean(row?.auto_approve_nudges),
      nudgeTemplate: row?.nudge_template || DEFAULT_NUDGE_TEMPLATE,
      otpTemplate: row?.otp_template || DEFAULT_OTP_TEMPLATE,
    };
  }

  /** Updates admin auto-approve mode and/or WhatsApp nudge/OTP templates. */
  async updateSettings(patch: Partial<AdminSettings>): Promise<AdminSettings> {
    const current = await this.getSettings();
    const autoApproveNudges = patch.autoApproveNudges ?? current.autoApproveNudges;
    const nudgeTemplate = patch.nudgeTemplate !== undefined ? patch.nudgeTemplate.trim() : current.nudgeTemplate;
    const otpTemplate = patch.otpTemplate !== undefined ? patch.otpTemplate.trim() : current.otpTemplate;

    if (!nudgeTemplate.includes("{{link}}")) {
      throw new UserError(422, "missing_link_placeholder", "Include {{link}} so the nudge message has an invite link.");
    }
    if (!otpTemplate.includes("{{code}}")) {
      throw new UserError(422, "missing_code_placeholder", "Include {{code}} so the login message has the verification code.");
    }

    await this.#sql`
      insert into identity.admin_settings (id, auto_approve_nudges, nudge_template, otp_template, updated_at)
      values (1, ${autoApproveNudges}, ${nudgeTemplate}, ${otpTemplate}, now())
      on conflict (id) do update set
        auto_approve_nudges = excluded.auto_approve_nudges,
        nudge_template = excluded.nudge_template,
        otp_template = excluded.otp_template,
        updated_at = now()`;

    return { autoApproveNudges, nudgeTemplate, otpTemplate };
  }

  /** Creates an anonymous opening message for an unregistered phone number (sent right away if auto-approve is on, otherwise queued for admin approval), or opens a chat if already joined. */
  async create(
    senderAccountId: string,
    rawPhone: string,
    text: string,
  ): Promise<{ status: "opened"; chatId: string; sent: boolean } | { status: "invited"; token: string; senderName: string; nudged: boolean; queued: boolean }> {
    const phone = normalisePhone(rawPhone);
    screen(text);
    const phoneHmac = hash("phone", phone);
    const phoneEnc = encryptPhone(phone);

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
      const [existing] = await tx<{ id: string; token: string; alias_name: string; nudge_status: AdminNudge["status"] }[]>`
        select i.id, i.token, al.name as alias_name, i.nudge_status
        from identity.invites i
        join identity.aliases al on al.id = i.sender_alias_id
        where i.sender_account_id = ${senderAccountId}
          and i.recipient_phone_hmac = ${phoneHmac}
          and i.claimed_at is null
        limit 1`;
      if (existing) {
        const deliverable = existing.nudge_status === "pending" || existing.nudge_status === "failed";
        if (deliverable) {
          await tx`update identity.invites set opening_text = ${text}, recipient_phone_enc = ${phoneEnc} where id = ${existing.id}`;
        }
        return {
          id: existing.id,
          token: existing.token,
          senderName: existing.alias_name,
          deliverable,
          queued: existing.nudge_status === "pending",
        };
      }

      if (!(await withinLimit(tx, senderAccountId, "opening:search", rules.searchRequestsPerDay, 24))) {
        throw new UserError(429, "too_many_openings", "You've reached today's limit for messaging new people. Try again tomorrow.");
      }

      const alias = await createOneOffAlias(tx, senderAccountId);
      const token = randomBytes(9).toString("base64url");
      const [inserted] = await tx<{ id: string }[]>`
        insert into identity.invites (token, sender_account_id, sender_alias_id, recipient_phone_hmac, recipient_phone_enc, nudge_status, opening_text)
        values (${token}, ${senderAccountId}, ${alias.id}, ${phoneHmac}, ${phoneEnc}, 'pending', ${text})
        returning id`;
      return { id: inserted!.id, token, senderName: alias.name, deliverable: true, queued: true };
    });

    if (created.deliverable) {
      const settings = await this.getSettings();
      if (settings.autoApproveNudges) {
        const delivery = await this.#deliverNudge({
          id: created.id,
          token: created.token,
          sender_alias_name: created.senderName,
          recipient_phone_hmac: phoneHmac,
          recipient_phone_enc: phoneEnc,
        }, settings.nudgeTemplate);
        return {
          status: "invited",
          token: created.token,
          senderName: created.senderName,
          nudged: delivery.status === "sent",
          queued: false,
        };
      }
    }

    return { status: "invited", token: created.token, senderName: created.senderName, nudged: false, queued: created.queued };
  }

  /** Admin view: lists pending and recent WhatsApp nudge requests without exposing raw unmasked phone numbers. */
  async listNudges(): Promise<AdminNudge[]> {
    const rows = await this.#sql<
      {
        id: string;
        token: string;
        sender_name: string;
        sender_real_name: string | null;
        recipient_phone_enc: string | null;
        opening_text: string;
        nudge_status: AdminNudge["status"];
        nudge_error: string | null;
        created_at: Date;
        decided_at: Date | null;
      }[]
    >`
      select i.id, i.token, al.name as sender_name, pr.real_name as sender_real_name,
        i.recipient_phone_enc, i.opening_text, i.nudge_status, i.nudge_error, i.created_at, i.decided_at
      from identity.invites i
      join identity.aliases al on al.id = i.sender_alias_id
      left join identity.profiles pr on pr.account_id = i.sender_account_id
      order by (i.nudge_status = 'pending') desc, i.created_at desc
      limit 100`;

    return rows.map((r) => {
      let maskedPhone = "Wiped";
      if (r.recipient_phone_enc) {
        try {
          maskedPhone = maskPhone(decryptPhone(r.recipient_phone_enc));
        } catch {
          maskedPhone = "Hidden";
        }
      }
      return {
        id: r.id,
        token: r.token,
        senderName: r.sender_name,
        senderRealName: r.sender_real_name,
        maskedPhone,
        openingText: r.opening_text,
        status: r.nudge_status,
        error: r.nudge_error,
        createdAt: r.created_at.toISOString(),
        decidedAt: r.decided_at?.toISOString() ?? null,
      };
    });
  }

  /** Admin action: accepts (sends via Evolution Go) or rejects a pending WhatsApp nudge, then wipes the encrypted phone. */
  async decideNudge(id: string, action: "accept" | "reject"): Promise<{ status: AdminNudge["status"]; error: string | null }> {
    if (action === "reject") {
      const [row] = await this.#sql<{ id: string }[]>`
        update identity.invites
        set nudge_status = 'rejected', recipient_phone_enc = null, decided_at = now(), nudge_error = null
        where id = ${id} and nudge_status in ('pending', 'failed')
        returning id`;
      if (!row) throw new UserError(404, "no_nudge", "Nudge request not found or already handled.");
      return { status: "rejected", error: null };
    }

    const [inv] = await this.#sql<InviteRow[]>`
      select i.*, al.name as sender_alias_name
      from identity.invites i
      join identity.aliases al on al.id = i.sender_alias_id
      where i.id = ${id}`;
    if (!inv) throw new UserError(404, "no_nudge", "Nudge request not found.");
    if (inv.nudge_status !== "pending" && inv.nudge_status !== "failed") {
      return { status: inv.nudge_status, error: null };
    }
    if (!inv.recipient_phone_enc) {
      await this.#sql`update identity.invites set nudge_status = 'failed', nudge_error = 'No encrypted phone payload available' where id = ${id}`;
      throw new UserError(409, "no_phone", "Phone payload is no longer available for this invite.");
    }

    const settings = await this.getSettings();
    const res = await this.#deliverNudge(inv, settings.nudgeTemplate);
    if (res.status === "failed") {
      throw new UserError(res.httpStatus ?? 502, res.code ?? "evolution_failed", res.error ?? "Could not send WhatsApp nudge.");
    }
    return { status: res.status, error: res.error };
  }

  async #deliverNudge(
    inv: Pick<InviteRow, "id" | "token" | "sender_alias_name" | "recipient_phone_hmac" | "recipient_phone_enc">,
    nudgeTemplate: string,
  ): Promise<{ status: AdminNudge["status"]; error: string | null; httpStatus?: number; code?: string }> {
    if (!config.evolutionUrl || !config.evolutionKey) {
      const msg = "Evolution API URL/key is not configured on the server.";
      await this.#sql`update identity.invites set nudge_status = 'failed', nudge_error = ${msg} where id = ${inv.id}`;
      return { status: "failed", error: msg, httpStatus: 503, code: "no_evolution" };
    }
    if (!inv.recipient_phone_enc) {
      const msg = "No encrypted phone payload available";
      await this.#sql`update identity.invites set nudge_status = 'failed', nudge_error = ${msg} where id = ${inv.id}`;
      return { status: "failed", error: msg, httpStatus: 409, code: "no_phone" };
    }

    const phone = decryptPhone(inv.recipient_phone_enc);
    const outcome = await this.#sendEvolutionNudge(phone, inv.recipient_phone_hmac, inv.token, inv.sender_alias_name, nudgeTemplate);

    if (outcome.outcome === "sent") {
      await this.#sql`
        update identity.invites
        set nudge_status = 'sent', recipient_phone_enc = null, decided_at = now(), nudge_error = null
        where id = ${inv.id}`;
      return { status: "sent", error: null };
    }
    if (outcome.outcome === "skipped") {
      await this.#sql`
        update identity.invites
        set nudge_status = 'skipped', recipient_phone_enc = null, decided_at = now(), nudge_error = ${outcome.reason}
        where id = ${inv.id}`;
      return { status: "skipped", error: outcome.reason };
    }
    await this.#sql`
      update identity.invites set nudge_status = 'failed', nudge_error = ${outcome.reason} where id = ${inv.id}`;
    return { status: "failed", error: outcome.reason, httpStatus: 502, code: "evolution_failed" };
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

  async #sendEvolutionNudge(
    phone: string,
    phoneHmac: Buffer,
    token: string,
    senderName: string,
    nudgeTemplate: string,
  ): Promise<{ outcome: "sent" } | { outcome: "skipped" | "failed"; reason: string }> {
    const optoutToken = randomBytes(9).toString("base64url");
    const [slot] = await this.#sql<{ optout_token: string }[]>`
      insert into identity.nudge_limits (phone_hmac, optout_token, last_nudged_at)
      values (${phoneHmac}, ${optoutToken}, now())
      on conflict (phone_hmac) do update set last_nudged_at = now()
      where not identity.nudge_limits.opted_out
        and (identity.nudge_limits.last_nudged_at is null
          or identity.nudge_limits.last_nudged_at < now() - interval '30 days')
      returning optout_token`;
    if (!slot) {
      return { outcome: "skipped", reason: "Recipient opted out or was already nudged within the last 30 days." };
    }

    const link = `${config.publicWebUrl}/#/i/${token}`;
    const stop = `${config.publicWebUrl}/#/stop/${slot.optout_token}`;
    let text = renderTemplate(nudgeTemplate || DEFAULT_NUDGE_TEMPLATE, { link, sender: senderName, stop });
    if (!text.includes(link)) text = `${text}\n\n${link}`;

    const sent = await sendEvolutionText(phone, text);
    if (!sent.ok) {
      await this.#sql`update identity.nudge_limits set last_nudged_at = null where phone_hmac = ${phoneHmac}`;
      return { outcome: "failed", reason: sent.reason };
    }
    return { outcome: "sent" };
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
          values (${chatId}, ${inv.sender_alias_id}, 1, ${inv.opening_text}, ${blocked})`;
      } else {
        const [fallback] = await tx<{ id: string }[]>`
          select id from chat.chats where pair_key = any(${keys}) order by created_at limit 1`;
        chatId = fallback!.id;
      }
    }

    await tx`
      update identity.invites
      set claimed_by_account_id = ${recipientAccountId}, claimed_chat_id = ${chatId},
          recipient_phone_enc = null, claimed_at = now()
      where id = ${inv.id}`;

    return { chatId, blocked };
  }
}
