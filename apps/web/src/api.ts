import type { AdminChatMessage, AdminChatSummary, AdminNudge, AdminSettings, ApiError, Chat, Me, Message, Nearby, ReportReason, SearchResult, SearchResults, ServerEvent } from "@touch-grass/shared";

/** A failure with a message that can be shown as it is. */
export class Failure extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const DEVICE_TOKEN_KEY = "tg_device_token";

function readDeviceToken(): string | null {
  try {
    return localStorage.getItem(DEVICE_TOKEN_KEY);
  } catch {
    return null;
  }
}

function writeDeviceToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(DEVICE_TOKEN_KEY, token);
    else localStorage.removeItem(DEVICE_TOKEN_KEY);
  } catch {
    // Ignore storage quota or restricted browsing mode errors.
  }
}

async function call<T>(method: string, path: string, body?: object): Promise<T> {
  const token = readDeviceToken();
  const headers: Record<string, string> = {};
  if (body) headers["content-type"] = "application/json";
  if (token) headers.authorization = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      ...(Object.keys(headers).length > 0 && { headers }),
      ...(body && { body: JSON.stringify(body) }),
    });
  } catch {
    throw new Failure(0, "Can't reach Touch Grass. Check your connection and try again.");
  }
  if (res.ok) return (res.status === 204 ? undefined : await res.json()) as T;
  if (res.status === 401) writeDeviceToken(null);
  const error = (await res.json().catch(() => null)) as ApiError | null;
  throw new Failure(res.status, error?.message ?? "Something went wrong on our side. Try again.");
}

const post = <T = void>(path: string, body?: object) => call<T>("POST", path, body);

/** Someone in the nearby list, someone found by real name, or the person behind a chat. */
export type Target = { kind: "nearby" | "people" | "chats"; id: string; name: string };

export const api = {
  me: () => call<Me>("GET", "/me"),
  /** Signs in straight away when the server has login codes turned off for testing. */
  requestCode: async (phone: string) => {
    const res = await post<{ signedIn: boolean; deviceToken?: string }>("/login/code", { phone });
    if (res.signedIn && res.deviceToken) writeDeviceToken(res.deviceToken);
    return res;
  },
  verifyCode: async (phone: string, code: string) => {
    const res = await post<{ deviceToken?: string } | undefined>("/login/verify", { phone, code });
    if (res?.deviceToken) writeDeviceToken(res.deviceToken);
  },
  ensureDeviceToken: async () => {
    if (readDeviceToken()) return;
    const res = await post<{ deviceToken: string }>("/session/device");
    writeDeviceToken(res.deviceToken);
  },
  logOut: async () => {
    try {
      await post("/logout");
    } finally {
      writeDeviceToken(null);
    }
  },
  deleteAccount: async () => {
    try {
      await call<void>("DELETE", "/account");
    } finally {
      writeDeviceToken(null);
    }
  },
  declareAge: (birthDate: string) => post<Me>("/me/age", { birthDate, acceptTerms: true }),
  detectCity: () => call<{ city: string | null; source: string }>("GET", "/location/detect"),
  setCity: (city: string) => call<Me>("PUT", "/me/city", { city }),
  setStatus: (text: string) => call<Me>("PUT", "/me/status", { text }),
  nearby: () => post<Nearby>("/nearby"),
  completeName: (name: string, username: string, about: string, searchable: boolean, city?: string | null) =>
    post<Me>("/me/name", { name, username, about, searchable, ...(city ? { city } : {}) }),
  checkHandle: (handle: string) =>
    call<{ available: boolean; handle: string | null; reason?: string }>("GET", `/handles/check?handle=${encodeURIComponent(handle)}`),
  verify: (name: string, about: string, searchable: boolean) => post<Me>("/me/verify", { name, about, searchable }),
  updateProfile: (profile: { name?: string; handle?: string; about: string; searchable: boolean; showDistance: boolean }) => call<Me>("PUT", "/me/profile", profile),
  setPhoto: (jpeg: string | null) => call<Me>("PUT", "/me/photo", { jpeg }),
  search: (name: string) => post<SearchResults>("/search", { name }),
  matchContacts: (phones: string[]) => post<{ people: SearchResult[] }>("/contacts/match", { phones }),
  invitePhone: (phone: string, text: string) =>
    post<{ status: "opened"; chatId: string; sent: boolean } | { status: "invited"; token: string; senderName: string; nudged: boolean; queued?: boolean }>("/contacts/invite", { phone, text }),
  admin: {
    unlock: (key: string) => post<Me>("/admin/unlock", { key }),
    settings: () => call<AdminSettings>("GET", "/admin/settings"),
    saveSettings: (body: Partial<AdminSettings>) => call<AdminSettings>("PUT", "/admin/settings", body),
    nudges: () => call<{ nudges: AdminNudge[] }>("GET", "/admin/nudges"),
    decideNudge: (id: string, action: "accept" | "reject") =>
      post<{ status: AdminNudge["status"]; error: string | null }>(`/admin/nudges/${id}/${action}`),
    chats: () => call<{ chats: AdminChatSummary[] }>("GET", "/admin/chats"),
    messages: (id: string) => call<{ messages: AdminChatMessage[] }>("GET", `/admin/chats/${id}/messages`),
  },
  previewInvite: (token: string) => call<{ exists: boolean; claimed: boolean; senderName: string | null }>("GET", `/invites/${encodeURIComponent(token)}`),
  claimInvite: (token: string) => post<{ self: boolean; chatId: string | null }>(`/invites/${encodeURIComponent(token)}/claim`),
  stopInvites: (token: string) => post<{ stopped: boolean }>(`/invites/stop/${encodeURIComponent(token)}`),
  byLink: (id: string) => call<{ person: SearchResult | null; isSelf: boolean }>("GET", `/to/${encodeURIComponent(id)}`),
  open: (t: Target, text: string) => post<{ chatId: string; sent: boolean }>(`/${t.kind}/${t.id}/chat`, { text }),
  chat: (id: string, step: "reveal" | "swap" | "offer") => post(`/chats/${id}/${step}`),
  withdrawOffer: (id: string) => call<void>("DELETE", `/chats/${id}/offer`),
  chats: () => call<Chat[]>("GET", "/chats"),
  messages: (id: string) => call<Message[]>("GET", `/chats/${id}/messages`),
  send: (id: string, text: string) => post<Message>(`/chats/${id}/messages`, { text }),
  markRead: (id: string) => post(`/chats/${id}/read`),
  answer: (id: string, answer: "accept" | "ignore") => post(`/chats/${id}/answer`, { answer }),
  remove: (id: string) => call<void>("DELETE", `/chats/${id}`),
  block: (t: Target) => post(`/${t.kind}/${t.id}/block`),
  report: (t: Target, reason: ReportReason, note: string) => post(`/${t.kind}/${t.id}/report`, { reason, note }),
  dev: {
    code: () => call<{ code: string | null }>("GET", "/dev/code"),
    testData: () => post("/dev/test-data"),
    signIn: (phone: string) => post("/dev/sign-in", { phone }),
    people: (city: string, count: number) => post("/dev/people", { city, count }),
    request: (from: "nearby" | "search") => post("/dev/request", { from }),
    verify: (approve: boolean) => post("/dev/verify", { approve }),
  },
};

export const explain = (error: unknown) => (error instanceof Failure ? error.message : "Something went wrong. Try again.");

type Listener = (event: ServerEvent | { type: "connected" }) => void;
const listeners = new Set<Listener>();
export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function liveHost(): string {
  const custom = import.meta.env.VITE_WS_HOST as string | undefined;
  if (custom) return custom;
  if (location.hostname.endsWith(".deployinn.com") && !location.hostname.endsWith("-api.deployinn.com")) {
    return location.host.replace(".deployinn.com", "-api.deployinn.com");
  }
  return location.host;
}

/** Keeps a live connection open. "connected" means anything could have been missed, so reload. */
export function connect(): () => void {
  let socket: WebSocket | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let wait = 500;
  let stopped = false;
  const tell = (event: Parameters<Listener>[0]) => listeners.forEach((l) => l(event));
  const proto = location.protocol === "https:" ? "wss" : "ws";
  const host = liveHost();

  const start = async () => {
    try {
      let url = `${proto}://${host}/api/live`;
      if (host !== location.host || readDeviceToken()) {
        const { ticket } = await post<{ ticket: string }>("/live/ticket");
        if (stopped) return;
        url += `?ticket=${encodeURIComponent(ticket)}`;
      }
      if (stopped) return;
      socket = new WebSocket(url);
      socket.onopen = () => {
        wait = 500;
        tell({ type: "connected" });
      };
      socket.onmessage = (e) => tell(JSON.parse(e.data));
      socket.onclose = () => {
        if (stopped) return;
        retry = setTimeout(() => void start(), wait);
        wait = Math.min(wait * 2, 10_000);
      };
    } catch {
      if (stopped) return;
      retry = setTimeout(() => void start(), wait);
      wait = Math.min(wait * 2, 10_000);
    }
  };

  // Fallback poll only when WebSocket isn't open (e.g. restrictive network).
  const fallback = setInterval(() => {
    if (!document.hidden && socket?.readyState !== WebSocket.OPEN) tell({ type: "connected" });
  }, 4_000);
  const onShow = () => {
    if (!document.hidden) tell({ type: "connected" });
  };
  document.addEventListener("visibilitychange", onShow);
  void start();

  return () => {
    stopped = true;
    clearTimeout(retry);
    clearInterval(fallback);
    document.removeEventListener("visibilitychange", onShow);
    socket?.close();
  };
}
