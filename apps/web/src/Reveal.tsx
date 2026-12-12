import { useState } from "react";
import type { Chat, Me } from "@touch-grass/shared";
import { api } from "./api.ts";
import { Face, nameOf } from "./Face.tsx";
import { Dialog, Problem, useAction } from "./ui.tsx";

type Ready = Extract<Me, { stage: "ready" }>;
export type RevealStep = "reveal" | "offer" | "swap";

/** Confirms a reveal, an offer to swap, or accepting one. All of them can end with your name being seen. */
export function Reveal({ step, chat, me, onClose, onDone }: { step: RevealStep; chat: Chat; me: Ready; onClose: () => void; onDone: () => void }) {
  const { busy, error, run } = useAction();
  const [revealed, setRevealed] = useState(false);
  const name = nameOf(chat);
  const { profile } = me;

  const from = new Date(me.changeableAt);
  const locked = from > new Date();
  if (revealed) {
    return (
      <Dialog title={`${name} knows who you are`} onClose={onClose}>
        <p>They can also recognise {me.username} in the nearby list from now on. {locked
          ? `If you don't want that, you can change your username from ${from.toLocaleString([], { weekday: "long", hour: "numeric", minute: "2-digit" })}.`
          : "Change your username if you don't want that."}</p>
        {!locked && <a className="main" href="#/you">Change username</a>}
        <button className="second" onClick={onClose}>{locked ? "OK" : `Keep ${me.username}`}</button>
      </Dialog>
    );
  }
  if (profile.state !== "verified") {
    return (
      <Dialog title="Verify your name first" onClose={onClose}>
        <p>{profile.state === "pending" ? "We're still checking your name. Try again once that's done." : "A reveal only means something if the name is real, so we check it first."}</p>
        {profile.state !== "pending" && <a className="main" href="#/you">Verify my name</a>}
      </Dialog>
    );
  }
  const confirm = () => run(async () => {
    await api.chat(chat.id, step);
    onDone();
    // Only worth saying while the name they know is the one still showing in the list.
    if (step !== "offer" && chat.youAre === me.username) setRevealed(true);
    else onClose();
  });
  const words = {
    reveal: { title: `Tell ${name} who you are?`, label: "Reveal my name", first: `${name} will see this, and you won't see any more about them than you do now.` },
    offer: { title: "Offer to swap names?", label: "Send offer", first: `If ${name} accepts, you'll both see each other's name and photo at the same moment. Until then neither of you sees anything.` },
    swap: { title: `Swap names with ${name}?`, label: "Swap names", first: `${name} will see this, and you'll see their name and photo.` },
  }[step];
  return (
    <Dialog title={words.title} onClose={onClose}>
      <p>{words.first}</p>
      <div className="person"><Face person={profile} size={64} /><div><strong>{profile.name}</strong>{profile.about && <p className="hint">{profile.about}</p>}</div></div>
      <p>This covers everything you've already said here, and it can't be undone.{step === "offer" && " You can withdraw the offer until they accept, but you can only offer once."}</p>
      <Problem text={error} />
      <button className="main" disabled={busy} onClick={confirm}>{words.label}</button>
    </Dialog>
  );
}
