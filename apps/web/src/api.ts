import type { ApiError, Chat, Me, Message, Nearby, ReportReason, SearchResults, ServerEvent } from "@touch-grass/shared";

/** A failure with a message that can be shown as it is. */
export class Failure extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function call<T>(method: string, path: string, body?: object): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      ...(body && { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
    });
  } catch {
    throw new Failure(0, "Can't reach Touch Grass. Check your connection and try again.");
  }
  if (res.ok) return (res.status === 204 ? undefined : await res.json()) as T;
  const error = (await res.json().catch(() => null)) as ApiError | null;
  throw new Failure(res.status, error?.message ?? "Something went wrong on our side. Try again.");
}

const post = <T = void>(path: string, body?: object) => call<T>("POST", path, body);

/** Someone in the nearby list, someone found by real name, or the person behind a chat. */
export type Target = { kind: "nearby" | "people" | "chats"; id: string; name: string };

export const api = {
  me: () => call<Me>("GET", "/me"),
  /** Signs in straight away when the server has login codes turned off for testing. */
  requestCode: (phone: string) => post<{ signedIn: boolean }>("/login/code", { phone }),
  verifyCode: (phone: string, code: string) => post("/login/verify", { phone, code }),
  logOut: () => post("/logout"),
  declareAge: (birthDate: string) => post<Me>("/me/age", { birthDate, acceptTerms: true }),
  shuffle: () => post<{ candidate: string }>("/me/username/shuffle"),
  takeUsername: () => post<Me>("/me/username"),
  setStatus: (text: string) => call<Me>("PUT", "/me/status", { text }),
  nearby: (cell: string) => post<Nearby>("/nearby", { cell }),
  verify: (name: string, about: string, searchable: boolean) => post<Me>("/me/verify", { name, about, searchable }),
  updateProfile: (profile: { about: string; searchable: boolean; showDistance: boolean }) => call<Me>("PUT", "/me/profile", profile),
  setPhoto: (jpeg: string | null) => call<Me>("PUT", "/me/photo", { jpeg }),
  search: (name: string) => post<SearchResults>("/search", { name }),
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
    people: (cell: string, count: number) => post("/dev/people", { cell, count }),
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

/** Keeps a live connection open. "connected" means anything could have been missed, so reload. */
export function connect(): () => void {
  let socket: WebSocket | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let wait = 500;
  let stopped = false;
  const tell = (event: Parameters<Listener>[0]) => listeners.forEach((l) => l(event));
  const start = () => {
    socket = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/live`);
    socket.onopen = () => {
      wait = 500;
      tell({ type: "connected" });
    };
    socket.onmessage = (e) => tell(JSON.parse(e.data));
    socket.onclose = () => {
      if (stopped) return;
      retry = setTimeout(start, wait);
      wait = Math.min(wait * 2, 15_000);
    };
  };
  start();
  return () => {
    stopped = true;
    clearTimeout(retry);
    socket?.close();
  };
}
