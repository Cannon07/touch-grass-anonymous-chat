import { UserError } from "./errors.ts";

// A first filter for statuses and opening messages, which reach people who haven't agreed to hear
// from the writer. It catches the obvious cases only; docs/spec.md lists a real abuse-screening
// service as something to add before launch.

const contact = [
  /https?:\/\/|www\./i,
  /\b[a-z0-9-]+\.(com|net|org|io|me|gg|in|co|uk|app|ly|xyz|link|tv|dev|ai)\b/i,
  /[\w.+-]+@[\w-]+/,
  /(^|\s)@\w{2,}/,
  /\d(?:[\s().-]*\d){6,}/,
  /\b(insta(gram)?|snap(chat)?|telegram|whatsapp|discord|kik)\b/i,
];

const abuse = [
  /\bk+y+s+\b/i,
  /\b(kill|hang|hurt) (yourself|urself)\b/i,
  /\b(i('ll| will)|gonna|going to) (kill|hurt|find|stab|shoot|rape) (you|u)\b/i,
  /\brap(e|ist)\b/i,
  /\b(send|show) (me )?(your |ur )?nudes?\b/i,
  /\b(whore|slut|cunt)\b/i,
];

export function screen(text: string): void {
  const plain = text.normalize("NFKC").replace(/[​-‏⁠﻿]/g, "");
  if (contact.some((p) => p.test(plain))) {
    throw new UserError(422, "contact_details", "Leave out links, handles and phone numbers. You can share those once you're chatting.");
  }
  if (abuse.some((p) => p.test(plain))) {
    throw new UserError(422, "abuse", "This looks threatening or abusive, so it wasn't posted. Reword it to continue.");
  }
}
