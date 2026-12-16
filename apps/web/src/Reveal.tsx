import type { Chat, Me } from "@touch-grass/shared";
import { api } from "./api.ts";
import { Face, nameOf } from "./Face.tsx";
import { AnonymousAvatar } from "./Identity.tsx";
import { Dialog, Problem, useAction, useToast } from "./ui.tsx";

type Ready = Extract<Me, { stage: "ready" }>;
export type RevealStep = "reveal";

/** Confirms a reveal: your name and photo become visible in this chat. */
export function Reveal({ chat, me, onClose, onDone }: { step?: RevealStep; chat: Chat; me: Ready; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const { busy, error, run } = useAction();
  const name = nameOf(chat);
  const { profile } = me;

  if (profile.state !== "verified") {
    return (
      <Dialog title="Add your name first" onClose={onClose}>
        <p>Add your name in Settings before revealing who you are in a chat.</p>
        <a className="main" href="#/settings">Go to Settings</a>
      </Dialog>
    );
  }
  const confirm = () => run(async () => {
    await api.chat(chat.id, "reveal");
    toast(`You told ${name} who you are`);
    onDone();
    onClose();
  });
  const words = { title: `Tell ${name} who you are?`, label: "Reveal my name", first: `${name} will see your name and photo, and you won't see any more about them than you do now.` };
  return (
    <Dialog title={words.title} onClose={onClose}>
      <p>{words.first}</p>
      <div className="reveal-transition" aria-hidden="true">
        <span className="reveal-side">
          <AnonymousAvatar name={chat.youAre} size={64} />
          <small>{chat.youAre}</small>
        </span>
        <span className="reveal-arrow">→</span>
        <span className="reveal-side">
          <Face person={profile} size={64} />
          <small>{profile.name}</small>
        </span>
      </div>
      <p className="hint">This covers everything you've already said here, and it can't be undone.</p>
      <Problem text={error} />
      <button className="main reveal-btn" disabled={busy} onClick={confirm}>{words.label}</button>
      <button className="second" disabled={busy} onClick={onClose}>Not yet</button>
    </Dialog>
  );
}
