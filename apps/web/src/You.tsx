import { useState, type ReactNode } from "react";
import type { Me } from "@touch-grass/shared";
import {
  AnonymousAvatar, ChevronIcon, EyeOffIcon, LinkIcon, LogoMark, LogoutIcon, MoonIcon, ShieldIcon, UserIcon,
} from "./Identity.tsx";
import { PrivacyToggles, ProfilePhotoEditor, RealName } from "./RealName.tsx";
import { Dialog, useToast } from "./ui.tsx";

/** One Telegram-style settings row: icon chip, label, optional value/chevron. */
function Row({ icon, label, sub, value, tone }: {
  icon: ReactNode; label: string; sub?: string; value?: string; tone?: "anon" | "reveal";
}) {
  return (
    <div className="settings-row">
      <span className={tone ? `settings-chip ${tone}` : "settings-chip"} aria-hidden="true">{icon}</span>
      <span className="settings-row-text">
        <span>{label}</span>
        {sub && <small>{sub}</small>}
      </span>
      {value && <span className="settings-value">{value}</span>}
    </div>
  );
}

export function Settings({ me, onMe, onLogOut }: { me: Extract<Me, { stage: "ready" }>; onMe: (me: Me) => void; onLogOut: () => void }) {
  const toast = useToast();
  const [confirmOut, setConfirmOut] = useState(false);
  const [safetyOpen, setSafetyOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme !== "light");
  const toggleTheme = (nextDark: boolean) => {
    setDark(nextDark);
    if (nextDark) delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = "light";
    localStorage.setItem("tg-theme", nextDark ? "dark" : "light");
  };
  const shareUrl = `${location.origin}/#/to/${me.linkId}`;
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const verified = me.profile.state === "verified" ? me.profile : null;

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
    <section className="pane settings">
      <div className="pane-head">
        <h1>Settings</h1>
      </div>

      <div className="settings-profile">
        {verified ? <ProfilePhotoEditor profile={verified} onMe={onMe} size={68} /> : <AnonymousAvatar name={me.username} size={68} />}
        <div>
          <strong>{verified ? verified.name : me.username}</strong>
          <span>{verified?.handle ? `@${verified.handle}` : `@${me.username}`}</span>
          {(verified?.about || me.status) && <span>{verified?.about || me.status}</span>}
        </div>
      </div>

      <h2 className="settings-head">Profile</h2>
      <div className="settings-card settings-form">
        <RealName profile={me.profile} onMe={onMe} />
      </div>

      <h2 className="settings-head">Your anonymous link</h2>
      <div className="settings-card">
        <Row icon={<LinkIcon />} label="Anonymous message link" sub="Anyone with this link can message you first. You'll see a made-up name, not theirs." tone="anon" />
        <div className="settings-body">
          <code className="share-url">{shareUrl}</code>
          {verified && !verified.handle && (
            <p className="hint">Set a username above to turn this into a short link (like {location.host}/#/to/yourname).</p>
          )}
          <div className="row">
            <button type="button" className="main small" onClick={() => void copyLink()}>Copy link</button>
            {canShare && <button type="button" className="second small" onClick={() => void shareLink()}>Share</button>}
          </div>
        </div>
      </div>

      <h2 className="settings-head">Privacy</h2>
      <div className="settings-card">
        {verified
          ? <div className="settings-body"><PrivacyToggles profile={verified} onMe={onMe} /></div>
          : <Row icon={<UserIcon />} label="Add your name first" sub="Privacy switches appear once your profile is set up above." tone="anon" />}
        <button type="button" className="settings-row settings-expand" aria-expanded={privacyOpen}
          onClick={() => setPrivacyOpen((open) => !open)}>
          <span className="settings-chip anon" aria-hidden="true"><EyeOffIcon /></span>
          <span className="settings-row-text">
            <span>How your privacy works</span>
            <small>Anonymous until you reveal, and what we can see</small>
          </span>
          <span className={privacyOpen ? "settings-chevron open" : "settings-chevron"} aria-hidden="true"><ChevronIcon /></span>
        </button>
        <div className={privacyOpen ? "settings-expand-body open" : "settings-expand-body"} aria-hidden={!privacyOpen}>
          <div className="settings-expand-inner">
            <div className="settings-point">
              <strong>Anonymous until you reveal</strong>
              <p>When you write first, they see a made-up name. Revealing is always your choice, and it can't be undone.</p>
            </div>
            <div className="settings-point">
              <strong>Safety checks</strong>
              <p>We can trace an account if reported or required by law. Chats aren't end-to-end encrypted, and we only open one if it's reported.</p>
            </div>
          </div>
        </div>
      </div>

      <h2 className="settings-head">Appearance</h2>
      <div className="settings-card">
        <label className="settings-row theme-row">
          <span className="settings-chip reveal" aria-hidden="true"><MoonIcon /></span>
          <span className="settings-row-text">
            <span>Dark theme</span>
            <small>{dark ? "Anonymous stays frosted, reveal stays warm." : "Light theme — same frosted anonymous, warm reveal."}</small>
          </span>
          <input type="checkbox" role="switch" className="theme-switch" checked={dark}
            aria-label="Dark theme" onChange={(e) => toggleTheme(e.target.checked)} />
        </label>
      </div>

      <h2 className="settings-head">Safety &amp; help</h2>
      <div className="settings-card">
        <button type="button" className="settings-row settings-expand" aria-expanded={safetyOpen}
          onClick={() => setSafetyOpen((open) => !open)}>
          <span className="settings-chip" aria-hidden="true"><ShieldIcon /></span>
          <span className="settings-row-text">
            <span>Safety &amp; help</span>
            <small>Report or block, how reveal works, and the rules</small>
          </span>
          <span className={safetyOpen ? "settings-chevron open" : "settings-chevron"} aria-hidden="true"><ChevronIcon /></span>
        </button>
        <div className={safetyOpen ? "settings-expand-body open" : "settings-expand-body"} aria-hidden={!safetyOpen}>
          <div className="settings-expand-inner">
            <div className="settings-point">
              <strong>Report or block</strong>
              <p>From any chat's options. They won't be told, and blocking can't be undone yet.</p>
            </div>
            <div className="settings-point">
              <strong>How reveal works</strong>
              <p>Reveal tells one person who you are in that chat. Swapping names reveals you both at the same moment, only if you both agree.</p>
            </div>
            <div className="settings-point">
              <strong>Adults only</strong>
              <p>Touch Grass is for people 18 or over. No threats, harassment, or sexual content involving anyone under 18.</p>
            </div>
          </div>
        </div>
      </div>

      <h2 className="settings-head">About</h2>
      <div className="settings-card">
        <button type="button" className="settings-row settings-expand" aria-expanded={aboutOpen}
          onClick={() => setAboutOpen((open) => !open)}>
          <span className="settings-chip plain" aria-hidden="true"><LogoMark size={30} /></span>
          <span className="settings-row-text">
            <span>Touch Grass</span>
            <small>Anonymous first. Reveal when ready.</small>
          </span>
          <span className={aboutOpen ? "settings-chevron open" : "settings-chevron"} aria-hidden="true"><ChevronIcon /></span>
        </button>
        <div className={aboutOpen ? "settings-expand-body open" : "settings-expand-body"} aria-hidden={!aboutOpen}>
          <div className="settings-expand-inner">
            <div className="settings-point">
              <strong>What it is</strong>
              <p>Message someone whose name you know, without them knowing yours. You appear under a made-up name until you choose to reveal yourself.</p>
            </div>
            <div className="settings-point">
              <strong>How it works</strong>
              <p>Find someone nearby or by name, send the first message anonymously, and reveal when you're ready — or offer to swap names so you both come into focus at once.</p>
            </div>
            <div className="settings-point">
              <strong>Your number stays yours</strong>
              <p>Your phone number is never shown to anyone. Chats aren't end-to-end encrypted, and we only open one if it's reported.</p>
            </div>
          </div>
        </div>
      </div>

      <button type="button" className="settings-signout" onClick={() => setConfirmOut(true)}>
        <span className="settings-chip danger" aria-hidden="true"><LogoutIcon /></span>
        <span>Sign out</span>
      </button>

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
