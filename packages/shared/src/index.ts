// The contract between the web app and the server. Nothing here may carry an account ID, a phone
// number, or anything else that links a username to a person.

/** H3 resolution of the location grid: cells roughly 1 km across. */
export const GRID_RESOLUTION = 8;

export const STATUS_MAX = 80;
export const OPENING_MAX = 280;
export const MESSAGE_MAX = 2000;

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
  | { stage: "username"; candidate: string; devTools: boolean }
  | {
      stage: "ready";
      username: string;
      status: string | null;
      /** ISO time from which the username can be replaced. */
      changeableAt: string;
      /** ISO time at which a new username starts appearing in lists, if that is still ahead. */
      visibleFrom: string | null;
      devTools: boolean;
    };

export interface NearbyPerson {
  /** Identifies the username, not the person: a replaced username gets a new one. */
  id: string;
  name: string;
  status: string | null;
  /** Set when you already have a chat with this username. */
  chatId: string | null;
}

export type Nearby =
  | { enough: true; total: number; withinKm: number; people: NearbyPerson[] }
  | { enough: false };

/**
 * sent: you wrote first and have had no answer. The server never says whether that is because the
 *   request was ignored, blocked or not yet seen.
 * request: they wrote first and are waiting for you.
 */
export type ChatState = "sent" | "request" | "open";

export interface Chat {
  id: string;
  name: string;
  /** The username this person knows you by, which may not be your current one. */
  youAre: string;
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

export interface ApiError {
  error: string;
  message: string;
}
