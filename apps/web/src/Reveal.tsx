import type { Chat, Me } from "@touch-grass/shared";
import { api } from "./api.ts";
import { Face, nameOf } from "./Face.tsx";
import { AnonymousAvatar } from "./Identity.tsx";
import { Dialog, Problem, useAction, useToast } from "./ui.tsx";

type Ready = Extract<Me, { stage: "ready" }>;
export type RevealStep = "reveal" | "offer" | "swap";

/** Confirms a reveal, an offer to swap, or accepting one. All of them can end with your name being seen. */
export function Reveal({ step, chat, me, onClose, onDone }: { step: RevealStep; chat: Chat; me: Ready; onClose: () => void; onDone: () => void }) {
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
    await api.chat(chat.id, step);
    toast(step === "reveal" ? `You told ${name} who you are` : step === "swap" ? `You and ${name} swapped names` : `Offer sent to ${name}`);
    onDone();
    onClose();
  });
  const words = {
    reveal: { title: `Tell ${name} who you are?`, label: "Reveal my name", first: `${name} will see your name and photo, and you won't see any more about them than you do now.` },
    offer: { title: "Offer to swap names?", label: "Send offer", first: `If ${name} accepts, you'll both see each other's name and photo at the same moment. Until then neither of you sees anything.` },
    swap: { title: `Swap names with ${name}?`, label: "Swap names", first: `${name} will see this, and you'll see their name and photo.` },
  }[step];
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
      <p className="hint">This covers everything you've already said here, and it can't be undone.{step === "offer" && " You can withdraw the offer until they accept, but you can only offer once."}</p>
      <Problem text={error} />
      <button className="main reveal-btn" disabled={busy} onClick={confirm}>{words.label}</button>
      <button className="second" disabled={busy} onClick={onClose}>Not yet</button>
    </Dialog>
  );
}
