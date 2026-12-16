import { useState } from "react";
import type { Me } from "@touch-grass/shared";
import { LogoMark } from "./Identity.tsx";
import { Dialog } from "./ui.tsx";
import { RealName } from "./RealName.tsx";
import { useToast } from "./ui.tsx";

export function You({ me, onMe, onLogOut }: { me: Extract<Me, { stage: "ready" }>; onMe: (me: Me) => void; onLogOut: () => void }) {
  const toast = useToast();
  const [confirmOut, setConfirmOut] = useState(false);
  const shareUrl = `${location.origin}/#/to/${me.linkId}`;
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast("Link copied");
    } catch {
      toast("Copy failed — select and copy the link");
    }
  };

  const shareLink = async () => {
    try {
      await navigator.share({
        title: "Message me anonymously on Touch Grass",
        text: "Send me an anonymous message on Touch Grass:",
        url: shareUrl,
      });
    } catch {
      await copyLink();
    }
  };

  return (
    <section className="pane you">
      <h1 className="wordmark"><LogoMark size={34} /> You</h1>
      <div className="share-card">
        <h2>Your anonymous message link</h2>
        <p className="hint">Put this in your bio or send it to anyone. They can write you an anonymous message without knowing your handle.</p>
        <code className="share-url">{shareUrl}</code>
        {me.profile.state === "verified" && !me.profile.handle && (
          <p className="hint">Set a username below to turn this into a short link (like {location.host}/#/to/yourname).</p>
        )}
        <div className="row">
          <button type="button" className="main small" onClick={() => void copyLink()}>Copy link</button>
          {canShare && <button type="button" className="second small" onClick={() => void shareLink()}>Share</button>}
        </div>
      </div>

      <h2 className="section-head">Your profile</h2>
      <div className="card profile-card">
        <RealName profile={me.profile} onMe={onMe} />
      </div>

      <h2 className="section-head">Privacy &amp; safety</h2>
      <div className="card privacy-card">
        <p>When you write first to someone nearby or in your contacts, you stay anonymous until you choose to reveal yourself. We can trace an account if reported or required by law, and chats aren't end-to-end encrypted.</p>
        <button className="second danger-text sign-out" onClick={() => setConfirmOut(true)}>Sign out</button>
      </div>
      {confirmOut && (
        <Dialog title="Sign out?" onClose={() => setConfirmOut(false)}>
          <p>You'll need a new code to sign back in. Your chats stay as they are.</p>
          <button className="danger" onClick={onLogOut}>Sign out</button>
          <button className="second" onClick={() => setConfirmOut(false)}>Stay signed in</button>
        </Dialog>
      )}
    </section>
  );
}
