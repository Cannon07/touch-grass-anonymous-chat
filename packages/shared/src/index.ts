// The contract between the web app and the server. Nothing here may carry an account ID, a phone
// number, or anything else that links a username to a person.

export const CITY_MAX = 80;

export const STATUS_MAX = 80;
export const OPENING_MAX = 280;
export const MESSAGE_MAX = 2000;

export const HANDLE_MIN = 3;
export const HANDLE_MAX = 30;
export const REAL_NAME_MAX = 80;
export const ABOUT_MAX = 60;
/** Photos are square JPEGs, shrunk in the browser. */
export const PHOTO_SIZE = 192;
export const PHOTO_MAX_BYTES = 40_000;

export const REPORT_REASONS = {
  threat: "Threats or violence",
  minor: "Involves someone under 18",
  stalking: "Stalking or tracking me",
  harassment: "Harassment or hate",
  sexual: "Unwanted sexual content",
  spam: "Spam or scam",
  other: "Something else",
} as const;
export type ReportReason = keyof typeof REPORT_REASONS;

export type Me =
  | { stage: "age"; devTools: boolean }
  | { stage: "refused"; devTools: boolean }
  | { stage: "name"; devTools: boolean }
  | {
      stage: "ready";
      username: string;
      city: string;
      linkId: string;
      status: string | null;
      /** ISO time from which the username can be replaced. */
      changeableAt: string;
      /** ISO time at which a new username starts appearing in lists, if that is still ahead. */
      visibleFrom: string | null;
      profile: Profile;
      devTools: boolean;
      isAdmin?: boolean;
    };

/** Your own real-name profile. */
export type Profile =
  | { state: "none" }
  /** willBeFindable: they asked to be found by name once the name is verified. */
  | { state: "pending" | "declined"; name: string; about: string; willBeFindable: boolean }
  | ({ state: "verified"; handle: string | null; searchable: boolean; showDistance: boolean } & RealPerson);

/** Someone's real identity, sent only to people who searched for them or whom they told. */
export interface RealPerson {
  name: string;
  about: string;
  /** A data URL, so that no photo has an address that could be shared or compared. */
  photo: string | null;
}

export type DistanceBand = "nearby" | "area" | "far";

export interface SearchResult extends RealPerson {
  id: string;
  /** Null when they don't share it, aren't active, or too few people are around. It doesn't say which. */
  distance: DistanceBand | null;
  /** Set when you already wrote to them from search. */
  chatId: string | null;
}

export interface SearchResults {
  people: SearchResult[];
  /** There were more matches than are shown. */
  more: boolean;
}

export interface NearbyPerson {
  /** Identifies the person's profile alias; opening a chat keeps the initiator anonymous. */
  id: string;
  name: string;
  about: string;
  photo: string | null;
  status: string | null;
  /** Set when you already have a chat with this person. */
  chatId: string | null;
}

export type Nearby =
  | { enough: true; total: number; city: string; scope: "city" | "anywhere"; people: NearbyPerson[] }
  /** How many other people there must be before the list is shown. Never how many there are. */
  | { enough: false; needed: number; city: string };

/**
 * sent: you wrote first and have had no answer. The server never says whether that is because the
 *   request was ignored, blocked or not yet seen.
 * request: they wrote first and are waiting for you.
 */
export type ChatState = "sent" | "request" | "open";

export interface Chat {
  id: string;
  /** "search" chats started from a real-name search, so one side is named from the start. */
  kind: "nearby" | "search";
  /** Their username in this chat, or null if you found them by real name. */
  username: string | null;
  /** Who they are, once you're allowed to know. */
  person: RealPerson | null;
  /** The name this person knows you by here, which may not be your current username. */
  youAre: string;
  /** They can see your real name in this chat. */
  youAreKnown: boolean;
  /** An open offer to swap names, by who made it. */
  offer: "mine" | "theirs" | null;
  /** You can still offer to swap. Each person gets one offer per chat. */
  canOffer: boolean;
  state: ChatState;
  lastText: string;
  lastAt: string;
  unread: number;
}

export interface Message {
  id: string;
  mine: boolean;
  text: string;
  at: string;
}

export type ServerEvent =
  | { type: "chats" }
  | { type: "message"; chatId: string; message: Message }
  | { type: "removed"; chatId: string };

/** Ready-made accounts for trying the app out. They exist only where developer tools are on. */
export const TEST_ACCOUNTS = [
  { phone: "+447700900001", name: "Alice Moreau", about: "Has chats in every state" },
  { phone: "+447700900002", name: "Ben Achebe", about: "Verified, and chatting with Alice" },
  { phone: "+447700900003", name: "Chloe Tan", about: "Waiting for a name check" },
] as const;
/** Where they are: London. */
export const TEST_CITY = "London";

export interface AdminNudge {
  id: string;
  token: string;
  senderName: string;
  senderRealName: string | null;
  maskedPhone: string;
  openingText: string;
  status: "pending" | "sent" | "rejected" | "skipped" | "failed";
  error: string | null;
  createdAt: string;
  decidedAt: string | null;
}

export interface AdminChatSummary {
  id: string;
  kind: "nearby" | "search";
  state: "requested" | "ignored" | "accepted";
  senderLabel: string;
  recipientLabel: string;
  messageCount: number;
  lastText: string;
  lastAt: string;
}

export interface AdminChatMessage {
  id: string;
  senderLabel: string;
  text: string;
  withheld: boolean;
  at: string;
}

export const NUDGE_TEMPLATE_MAX = 1000;
export const DEFAULT_NUDGE_TEMPLATE = [
  "Someone who knows you left an anonymous 1-message hello on Touch Grass (as {{sender}}).",
  "",
  "Open to read or reply silently (they will never know if you ignore it):",
  "{{link}}",
  "",
  "Stop messages from Touch Grass: {{stop}}",
].join("\n");

export const OTP_TEMPLATE_MAX = 500;
export const DEFAULT_OTP_TEMPLATE = "Your Touch Grass login code is {{code}}. It expires in 10 minutes.";

export interface AdminSettings {
  autoApproveNudges: boolean;
  nudgeTemplate: string;
  otpTemplate: string;
}

export interface ApiError {
  error: string;
  message: string;
}
