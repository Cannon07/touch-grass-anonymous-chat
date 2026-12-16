import { useState } from "react";
import type { Chat, Me } from "@touch-grass/shared";
import { api } from "./api.ts";
import { Face, nameOf } from "./Face.tsx";
import { AnonymousAvatar } from "./Identity.tsx";
import { Dialog, Problem, useAction, useToast } from "./ui.tsx";

type Ready = Extract<Me, { stage: "ready" }>;
export type RevealStep = "reveal";

/** Confirms a reveal, then plays the focus-pull: frosted anonymous → sharp real you. */
export function Reveal({ chat, me, onClose, onDone }: { step?: RevealStep; chat: Chat; me: Ready; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const { busy, error, run } = useAction();
  const [phase, setPhase] = useState<"idle" | "revealing" | "done">("idle");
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
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    setPhase("revealing");
    try {
      // Let the focus-pull play while the reveal lands.
      await Promise.all([
        api.chat(chat.id, "reveal"),
        new Promise((resolve) => setTimeout(resolve, reduced ? 150 : 1150)),
      ]);
    } catch (e) {
      setPhase("idle");
      throw e;
    }
    setPhase("done");
    onDone();
    await new Promise((resolve) => setTimeout(resolve, reduced ? 100 : 550));
    toast(`You told ${name} who you are`);
    onClose();
  });

  const revealing = phase !== "idle";
  return (
    <Dialog title={phase === "done" ? "You're in focus" : `Tell ${name} who you are?`}
      onClose={revealing ? () => {} : onClose}>
      {!revealing && (
        <p>{name} will see your name and photo, and you won't see any more about them than you do now.</p>
      )}
      {revealing ? (
        <div className={`reveal-morph ${phase}`} aria-live="polite">
          <span className="reveal-morph-stage" aria-hidden="true">
            <span className="reveal-morph-ring" />
            <span className="reveal-morph-anon"><AnonymousAvatar name={chat.youAre} size={96} /></span>
            <span className="reveal-morph-real"><Face person={profile} size={96} /></span>
          </span>
          <span className="reveal-morph-names" aria-hidden="true">
            <small className="from">{chat.youAre}</small>
            <strong className="to">{profile.name}</strong>
          </span>
          <p className="hint">{phase === "done" ? `${name} now knows it's you.` : "Bringing you into focus…"}</p>
        </div>
      ) : (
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
      )}
      {!revealing && <p className="hint">This covers everything you've already said here, and it can't be undone.</p>}
      <Problem text={error} />
      {!revealing && (
        <>
          <button className="main reveal-btn" disabled={busy} onClick={() => void confirm()}>Reveal my name</button>
          <button className="second" disabled={busy} onClick={onClose}>Not yet</button>
        </>
      )}
    </Dialog>
  );
}
