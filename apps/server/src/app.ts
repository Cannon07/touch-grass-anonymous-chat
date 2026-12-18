import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import cookie from "@fastify/cookie";
import websocket from "@fastify/websocket";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import { z } from "zod";
import { ABOUT_MAX, CITY_MAX, HANDLE_MAX, MESSAGE_MAX, NUDGE_TEMPLATE_MAX, OPENING_MAX, OTP_TEMPLATE_MAX, PHOTO_MAX_BYTES, REAL_NAME_MAX, REPORT_REASONS, STATUS_MAX, type ReportReason } from "@touch-grass/shared";
import * as accounts from "./accounts.ts";
import { Chats } from "./chats.ts";
import { config, rules } from "./config.ts";
import type { Sql } from "./db.ts";
import { registerDevTools } from "./dev.ts";
import { UserError } from "./errors.ts";
import { Hub } from "./hub.ts";
import { Invites } from "./invites.ts";
import { getNearby, setStatus } from "./nearby.ts";
import { checkHandleAvailability, finishVerification, requestVerification, setPhoto, updateProfile } from "./profiles.ts";
import { byLink, matchContacts, search } from "./search.ts";

const SESSION = "tg_session";

export interface Options {
  sendCode: (phone: string, code: string) => void | Promise<void>;
  devTools?: boolean;
  skipLoginCode?: boolean;
}

const text = (max: number) => z.string().trim().min(1).max(max);
const byId = z.object({ id: z.uuid() });
const reportBody = z.object({
  reason: z.enum(Object.keys(REPORT_REASONS) as [ReportReason, ...ReportReason[]]),
  note: z.string().trim().max(500).default(""),
});

function allowedOrigin(origin: string, req: FastifyRequest): boolean {
  if (config.webOrigin && origin === config.webOrigin) return true;
  try {
    const originHost = new URL(origin).host;
    const rawHost = req.headers["x-forwarded-host"] ?? req.headers.host;
    const requestHost = Array.isArray(rawHost) ? rawHost[0] : rawHost;
    if (requestHost) {
      if (originHost === requestHost) return true;
      // Allow the paired web/api deployinn hostnames (e.g. touch-grass.deployinn.com -> touch-grass-api.deployinn.com).
      if (originHost.endsWith(".deployinn.com") && originHost.replace(".deployinn.com", "-api.deployinn.com") === requestHost) {
        return true;
      }
    }
  } catch {
    return false;
  }
  // alice.localhost and bob.localhost have separate cookies, so one browser can hold two people.
  return config.devTools && /^http:\/\/([a-z0-9-]+\.)?localhost(:\d+)?$/.test(origin);
}

export async function buildApp(sql: Sql, options: Options) {
  // Request logging stays off: it would record IP addresses next to what people are doing.
  const app = Fastify({ bodyLimit: 32 * 1024, trustProxy: true });
  const hub = new Hub();
  const chats = new Chats(sql, hub);
  const invites = new Invites(sql, hub, chats);
  await app.register(cookie);
  await app.register(websocket, { options: { maxPayload: 1024 } });

  app.setErrorHandler((error, _req, reply) => {
    if (error instanceof UserError) return reply.code(error.status).send({ error: error.code, message: error.message });
    if (error instanceof z.ZodError) return reply.code(422).send({ error: "invalid", message: "Something in that request wasn't valid." });
    const status = (error as { statusCode?: number }).statusCode;
    if (status && status < 500) return reply.code(status).send({ error: "invalid", message: "That request wasn't valid." });
    console.error(error);
    return reply.code(500).send({ error: "server", message: "Something went wrong on our side. Try again." });
  });

  // Browsers always send Origin on these requests, so this stops other sites acting as the user.
  app.addHook("onRequest", async (req) => {
    const origin = req.headers.origin;
    const changesThings = req.method !== "GET" || req.headers.upgrade !== undefined;
    if (changesThings && origin !== undefined && !allowedOrigin(origin, req)) {
      throw new UserError(403, "origin", "That request came from another site.");
    }
  });
  app.addHook("onSend", async (_req, reply) => {
    reply.header("cache-control", "no-store");
  });

  function tokenFrom(req: FastifyRequest): string | undefined {
    const cookie = req.cookies[SESSION];
    if (cookie) return cookie;
    const auth = req.headers.authorization;
    if (auth?.startsWith("Bearer ")) return auth.slice(7).trim() || undefined;
    return undefined;
  }

  async function who(req: FastifyRequest, reply?: FastifyReply): Promise<string> {
    const cookie = req.cookies[SESSION];
    const token = tokenFrom(req);
    const account = await accounts.accountForToken(sql, token);
    if (!account) throw new UserError(401, "signed_out", "Sign in to continue.");
    // Re-issue the HttpOnly cookie if the client authenticated via its saved device token.
    if (!cookie && token && reply) signIn(reply, token);
    return account;
  }
  const cookieOptions = { path: "/", httpOnly: true, sameSite: "lax", secure: config.production } as const;
  const signIn = (reply: FastifyReply, token: string) =>
    reply.setCookie(SESSION, token, { ...cookieOptions, maxAge: rules.sessionDays * 86_400 });

  const codesByIp = new Map<string, number[]>();
  function limitIp(ip: string): void {
    const hourAgo = Date.now() - 3_600_000;
    const recent = (codesByIp.get(ip) ?? []).filter((t) => t > hourAgo);
    if (recent.length >= rules.codesPerHourPerIp) throw new UserError(429, "too_many_codes", "That's too many codes. Try again in an hour.");
    codesByIp.set(ip, [...recent, Date.now()]);
  }

  // Signing in

  app.post("/api/login/code", async (req, reply) => {
    const phone = accounts.normalisePhone(z.object({ phone: z.string().max(40) }).parse(req.body).phone);
    if (!config.production && (options.skipLoginCode ?? config.skipLoginCode)) {
      const token = await accounts.signInWithPhone(sql, phone);
      return signIn(reply, token).send({ signedIn: true, deviceToken: token });
    }
    limitIp(req.ip);
    await options.sendCode(phone, await accounts.requestCode(sql, phone));
    return { signedIn: false };
  });
  app.post("/api/login/verify", async (req, reply) => {
    const body = z.object({ phone: z.string().max(40), code: z.string().trim().max(12) }).parse(req.body);
    const token = await accounts.verifyCode(sql, accounts.normalisePhone(body.phone), body.code);
    const acc = await accounts.accountForToken(sql, token);
    if (acc) await invites.claimForAccount(acc);
    return signIn(reply, token).send({ deviceToken: token });
  });
  app.post("/api/session/device", async (req, reply) => {
    const account = await who(req, reply);
    const existing = tokenFrom(req);
    if (existing) {
      signIn(reply, existing);
      return { deviceToken: existing };
    }
    const token = await accounts.createSession(sql, account);
    signIn(reply, token);
    return { deviceToken: token };
  });
  const ADMIN_COOKIE = "tg_admin";
  const sha = (v: string) => createHash("sha256").update(v).digest();
  const keyMatches = (candidate: unknown): boolean =>
    Boolean(config.adminKey && typeof candidate === "string" && timingSafeEqual(sha(candidate), sha(config.adminKey)));

  async function hasAdminAccess(req: FastifyRequest, accountId: string): Promise<boolean> {
    if (keyMatches(req.cookies[ADMIN_COOKIE]) || keyMatches(req.headers["x-admin-key"])) return true;
    return accounts.isPhoneAdmin(sql, accountId);
  }
  async function requireAdmin(req: FastifyRequest): Promise<string> {
    const accountId = await who(req);
    if (!(await hasAdminAccess(req, accountId))) throw new UserError(403, "forbidden", "Admin access required.");
    return accountId;
  }
  const meFor = async (req: FastifyRequest, accountId: string) =>
    accounts.getMe(sql, accountId, await hasAdminAccess(req, accountId));

  app.post("/api/logout", async (req, reply) => {
    const account = await who(req);
    const cookieToken = req.cookies[SESSION];
    const headerToken = tokenFrom(req);
    if (cookieToken) await accounts.endSession(sql, cookieToken);
    if (headerToken && headerToken !== cookieToken) await accounts.endSession(sql, headerToken);
    hub.disconnect(account);
    return reply.clearCookie(SESSION, cookieOptions).clearCookie(ADMIN_COOKIE, cookieOptions).code(204).send();
  });

  // You

  app.get("/", async () => ({ ok: true }));
  app.get("/api/health", async () => ({ ok: true }));

  app.get("/api/me", async (req, reply) => meFor(req, await who(req, reply)));
  app.delete("/api/account", async (req, reply) => {
    const account = await who(req, reply);
    const removed = await sql.begin(async (tx) => {
      const aliases = (await tx<{ id: string }[]>`select id from identity.aliases where account_id = ${account}`).map((r) => r.id);
      const others = aliases.length === 0 ? [] : await tx<{ chatId: string; otherAccount: string }[]>`
        select distinct m.chat_id as "chatId", oa.account_id as "otherAccount"
        from chat.members m
        join chat.members m2 on m2.chat_id = m.chat_id and m2.alias_id <> m.alias_id
        join identity.aliases oa on oa.id = m2.alias_id
        where m.alias_id = any(${aliases})`;
      const chatIds = [...new Set(others.map((r) => r.chatId))];
      if (aliases.length > 0) {
        await tx`delete from chat.reports where reporter_alias_id = any(${aliases}) or reported_alias_id = any(${aliases})`;
      }
      if (chatIds.length > 0) await tx`delete from chat.chats where id = any(${chatIds})`;
      const [row] = await tx<{ phone_hmac: Buffer }[]>`select phone_hmac from identity.accounts where id = ${account}`;
      if (row) {
        await tx`delete from identity.login_codes where phone_hmac = ${row.phone_hmac}`;
        await tx`delete from identity.invites where recipient_phone_hmac = ${row.phone_hmac}`;
      }
      // Sessions, profile, aliases, blocks, presence and limits cascade from the account.
      await tx`delete from identity.accounts where id = ${account}`;
      return others;
    });
    for (const { chatId, otherAccount } of removed) hub.send(otherAccount, { type: "removed", chatId });
    hub.disconnect(account);
    return reply.clearCookie(SESSION, cookieOptions).code(204).send();
  });
  app.get("/api/location/detect", async (req) => {
    await who(req);
    return accounts.detectCity(req.ip, req.headers);
  });
  app.post("/api/me/age", async (req) => {
    const account = await who(req);
    const body = z.object({ birthDate: z.string().max(10), acceptTerms: z.literal(true) }).parse(req.body);
    await accounts.declareAge(sql, account, body.birthDate);
    return accounts.getMe(sql, account);
  });
  app.post("/api/me/username/shuffle", async (req) => ({ candidate: await accounts.shuffleName(sql, await who(req)) }));
  app.post("/api/me/username", async (req) => {
    const account = await who(req);
    await accounts.takeName(sql, account);
    return accounts.getMe(sql, account);
  });
  for (const method of ["POST", "PUT"] as const) {
    app.route({
      method,
      url: "/api/me/city",
      handler: async (req) => {
        const account = await who(req);
        const { city } = z.object({ city: z.string().max(CITY_MAX) }).parse(req.body);
        await accounts.setCity(sql, account, city);
        return accounts.getMe(sql, account);
      },
    });
  }
  app.put("/api/me/status", async (req) => {
    const account = await who(req);
    await setStatus(sql, account, z.object({ text: z.string().max(STATUS_MAX) }).parse(req.body).text);
    return accounts.getMe(sql, account);
  });

  app.get("/api/handles/check", async (req) => {
    const account = await who(req);
    const { handle } = z.object({ handle: z.string().max(HANDLE_MAX + 4) }).parse(req.query);
    return checkHandleAvailability(sql, account, handle);
  });

  app.post("/api/me/name", async (req) => {
    const account = await who(req);
    const body = z.object({
      name: z.string().max(REAL_NAME_MAX),
      username: z.string().max(HANDLE_MAX + 4).optional(),
      about: z.string().max(ABOUT_MAX).default(""),
      searchable: z.boolean().default(true),
      city: z.string().max(CITY_MAX).nullable().optional(),
    }).parse(req.body);
    await accounts.completeOnboarding(sql, account, body);
    await invites.claimForAccount(account);
    return meFor(req, account);
  });
  app.post("/api/me/verify", async (req) => {
    const account = await who(req);
    await accounts.currentAlias(sql, account);
    const { name, ...extra } = z.object({
      name: z.string().max(REAL_NAME_MAX), about: z.string().max(ABOUT_MAX).default(""), searchable: z.boolean().default(true),
    }).parse(req.body);
    await requestVerification(sql, account, name, extra);
    await finishVerification(sql, account, true);
    return accounts.getMe(sql, account);
  });
  app.put("/api/me/profile", async (req) => {
    const account = await who(req);
    const body = z.object({
      name: z.string().max(REAL_NAME_MAX).optional(),
      handle: z.string().max(HANDLE_MAX + 4).optional(),
      about: z.string().max(ABOUT_MAX),
      searchable: z.boolean(),
      showDistance: z.boolean(),
    }).parse(req.body);
    await updateProfile(sql, account, body);
    return accounts.getMe(sql, account);
  });
  app.put("/api/me/photo", { bodyLimit: PHOTO_MAX_BYTES * 2 }, async (req) => {
    const account = await who(req);
    await setPhoto(sql, account, z.object({ jpeg: z.base64().min(8).nullable() }).parse(req.body).jpeg);
    return accounts.getMe(sql, account);
  });

  // Nearby, and people found by real name


  app.post("/api/nearby", async (req) => getNearby(sql, await who(req)));
  app.post("/api/nearby/:id/chat", async (req) => {
    const account = await who(req);
    return chats.open(account, byId.parse(req.params).id, z.object({ text: text(OPENING_MAX) }).parse(req.body).text);
  });
  app.post("/api/search", async (req) => search(sql, await who(req), z.object({ name: z.string().max(REAL_NAME_MAX) }).parse(req.body).name));
  app.post("/api/contacts/match", async (req) => {
    const account = await who(req);
    const { phones } = z.object({ phones: z.array(z.string().max(40)).max(100) }).parse(req.body);
    return { people: await matchContacts(sql, account, phones) };
  });
  app.post("/api/contacts/invite", async (req) => {
    const account = await who(req);
    const body = z.object({ phone: z.string().max(40), text: text(OPENING_MAX) }).parse(req.body);
    return invites.create(account, body.phone, body.text);
  });
  app.get("/api/invites/:token", async (req) => {
    const { token } = z.object({ token: z.string().trim().min(4).max(64) }).parse(req.params);
    return invites.preview(token);
  });
  app.post("/api/invites/:token/claim", async (req) => {
    const account = await who(req);
    const { token } = z.object({ token: z.string().trim().min(4).max(64) }).parse(req.params);
    return invites.claimByToken(account, token);
  });
  app.post("/api/invites/stop/:token", async (req) => {
    const { token } = z.object({ token: z.string().trim().min(4).max(64) }).parse(req.params);
    return { stopped: await invites.optOut(token) };
  });
  app.get("/api/to/:id", async (req) => {
    const account = await who(req);
    const { id } = z.object({ id: z.string().trim().min(1).max(64) }).parse(req.params);
    return byLink(sql, account, id);
  });
  app.post("/api/people/:id/chat", async (req) => {
    const account = await who(req);
    return chats.openFromSearch(account, byId.parse(req.params).id, z.object({ text: text(OPENING_MAX) }).parse(req.body).text);
  });
  for (const where of ["nearby", "people"] as const) {
    app.post(`/api/${where}/:id/block`, async (req, reply) => {
      await chats.blockFound(await who(req), where, byId.parse(req.params).id);
      return reply.code(204).send();
    });
    app.post(`/api/${where}/:id/report`, async (req, reply) => {
      const { reason, note } = reportBody.parse(req.body);
      await chats.reportFound(await who(req), where, byId.parse(req.params).id, reason, note);
      return reply.code(204).send();
    });
  }

  // Chats

  app.get("/api/chats", async (req) => chats.list(await who(req)));
  app.get("/api/chats/:id/messages", async (req) => chats.messages(await who(req), byId.parse(req.params).id));
  app.post("/api/chats/:id/messages", async (req) => {
    const account = await who(req);
    return chats.send(account, byId.parse(req.params).id, z.object({ text: text(MESSAGE_MAX) }).parse(req.body).text);
  });
  app.post("/api/chats/:id/read", async (req, reply) => {
    await chats.markRead(await who(req), byId.parse(req.params).id);
    return reply.code(204).send();
  });
  app.post("/api/chats/:id/answer", async (req, reply) => {
    const { answer } = z.object({ answer: z.enum(["accept", "ignore"]) }).parse(req.body);
    await chats.answer(await who(req), byId.parse(req.params).id, answer);
    return reply.code(204).send();
  });
  for (const [method, path, act] of [
    ["POST", "reveal", chats.reveal], ["POST", "swap", chats.swap],
    ["POST", "offer", chats.offer], ["DELETE", "offer", chats.withdrawOffer],
  ] as const) {
    app.route({
      method, url: `/api/chats/:id/${path}`,
      handler: async (req, reply) => {
        await act.call(chats, await who(req), byId.parse(req.params).id);
        return reply.code(204).send();
      },
    });
  }
  app.delete("/api/chats/:id", async (req, reply) => {
    await chats.remove(await who(req), byId.parse(req.params).id);
    return reply.code(204).send();
  });
  app.post("/api/chats/:id/block", async (req, reply) => {
    await chats.blockFromChat(await who(req), byId.parse(req.params).id);
    return reply.code(204).send();
  });
  app.post("/api/chats/:id/report", async (req, reply) => {
    const { reason, note } = reportBody.parse(req.body);
    await chats.reportFromChat(await who(req), byId.parse(req.params).id, reason, note);
    return reply.code(204).send();
  });

  // Admin moderation (nudge approval queue & ongoing chat viewer)

  app.post("/api/admin/unlock", async (req, reply) => {
    const account = await who(req);
    const { key } = z.object({ key: z.string().min(1).max(200) }).parse(req.body);
    if (!config.adminKey || !keyMatches(key)) {
      throw new UserError(403, "bad_admin_key", "Invalid admin key.");
    }
    reply.setCookie(ADMIN_COOKIE, key, { ...cookieOptions, maxAge: rules.sessionDays * 86_400 });
    return accounts.getMe(sql, account, true);
  });
  app.get("/api/admin/settings", async (req) => {
    await requireAdmin(req);
    return invites.getSettings();
  });
  app.put("/api/admin/settings", async (req) => {
    await requireAdmin(req);
    const body = z.object({
      autoApproveNudges: z.boolean().optional(),
      nudgeTemplate: z.string().trim().min(1).max(NUDGE_TEMPLATE_MAX).optional(),
      otpTemplate: z.string().trim().min(1).max(OTP_TEMPLATE_MAX).optional(),
    }).parse(req.body);
    return invites.updateSettings(body);
  });
  app.get("/api/admin/nudges", async (req) => {
    await requireAdmin(req);
    return { nudges: await invites.listNudges() };
  });
  app.post("/api/admin/nudges/:id/accept", async (req) => {
    await requireAdmin(req);
    return invites.decideNudge(byId.parse(req.params).id, "accept");
  });
  app.post("/api/admin/nudges/:id/reject", async (req) => {
    await requireAdmin(req);
    return invites.decideNudge(byId.parse(req.params).id, "reject");
  });
  app.get("/api/admin/chats", async (req) => {
    await requireAdmin(req);
    return { chats: await chats.adminListChats() };
  });
  app.get("/api/admin/chats/:id/messages", async (req) => {
    await requireAdmin(req);
    return { messages: await chats.adminMessages(byId.parse(req.params).id) };
  });

  // Live updates. The server only ever sends; anything the client sends is ignored.
  // A short-lived single-use ticket lets WebSockets connect directly to the API host when an HTTP proxy drops Upgrade headers.

  const wsTickets = new Map<string, { accountId: string; expiresAt: number }>();
  app.post("/api/live/ticket", async (req) => {
    const accountId = await who(req);
    const now = Date.now();
    if (wsTickets.size > 1000) {
      for (const [k, v] of wsTickets) if (v.expiresAt <= now) wsTickets.delete(k);
    }
    const ticket = randomBytes(24).toString("base64url");
    wsTickets.set(ticket, { accountId, expiresAt: now + 30_000 });
    return { ticket };
  });

  const accountOf = new WeakMap<object, string>();
  app.get("/api/live", {
    websocket: true,
    preValidation: async (req) => {
      const ticket = (req.query as { ticket?: string } | undefined)?.ticket;
      if (ticket) {
        const entry = wsTickets.get(ticket);
        wsTickets.delete(ticket);
        if (!entry || entry.expiresAt <= Date.now()) throw new UserError(401, "signed_out", "Sign in to continue.");
        accountOf.set(req, entry.accountId);
        return;
      }
      accountOf.set(req, await who(req));
    },
  }, (socket, req) => {
    const remove = hub.add(accountOf.get(req)!, socket);
    const ping = setInterval(() => socket.ping(), 30_000);
    socket.on("close", () => {
      clearInterval(ping);
      remove();
    });
    socket.on("error", () => socket.close());
  });

  if (options.devTools ?? config.devTools) registerDevTools(app, sql, chats, who, signIn);
  return app;
}
