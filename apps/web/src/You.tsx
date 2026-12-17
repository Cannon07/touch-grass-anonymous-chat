import { useState, type ReactNode } from "react";
import type { Me } from "@touch-grass/shared";
import {
  AnonymousAvatar, BackIcon, BellIcon, ChatIcon, ChevronIcon, DatabaseIcon, EyeOffIcon, GlobeIcon,
  LinkIcon, LogoMark, LogoutIcon, MoonIcon, ShieldIcon, SparklesIcon, TrashIcon, TypeIcon, UserIcon,
} from "./Identity.tsx";
import { api, explain } from "./api.ts";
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
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [notifications, setNotifications] = useState(() => localStorage.getItem("tg-notifications") === "on");
  const [language, setLanguage] = useState(() => localStorage.getItem("tg-language") ?? "en");
  const [enterSend, setEnterSend] = useState(() => localStorage.getItem("tg-enter-send") !== "off");
  const [textSize, setTextSize] = useState(() => localStorage.getItem("tg-text-size") ?? "medium");
  const [animations, setAnimations] = useState(() => localStorage.getItem("tg-animations") !== "off");

  const toggleNotifications = async (on: boolean) => {
    if (on && "Notification" in window && Notification.permission === "default") {
      await Notification.requestPermission().catch(() => "denied");
    }
    setNotifications(on);
    localStorage.setItem("tg-notifications", on ? "on" : "off");
    if (on && (!("Notification" in window) || Notification.permission !== "granted")) {
      toast("Notifications are blocked in your browser settings");
    }
  };
  const notificationNote = !("Notification" in window)
    ? "This browser doesn't support notifications."
    : Notification.permission === "denied"
      ? "Blocked in your browser settings — allow notifications for this site to use this."
      : "A quiet heads-up on this device when a message arrives and the tab is hidden. No message text is shown.";
  const changeLanguage = (code: string) => {
    setLanguage(code);
    localStorage.setItem("tg-language", code);
    document.documentElement.lang = code;
  };
  const changeTextSize = (size: string) => {
    setTextSize(size);
    localStorage.setItem("tg-text-size", size);
    const sizes: Record<string, string> = { small: "0.9rem", medium: "0.97rem", large: "1.06rem" };
    document.documentElement.style.setProperty("--msg-size", sizes[size] ?? "0.97rem");
  };
  const toggleAnimations = (on: boolean) => {
    setAnimations(on);
    localStorage.setItem("tg-animations", on ? "on" : "off");
    document.documentElement.classList.toggle("reduce-animations", !on);
  };
  const clearLocalData = () => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("tg-")) localStorage.removeItem(key);
    }
    location.reload();
  };
  const deleteAccount = async () => {
    setDeleting(true);
    setDeleteError(null);
    try {
      await api.deleteAccount();
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith("tg-")) localStorage.removeItem(key);
      }
      location.hash = "";
      location.reload();
    } catch (e) {
      setDeleting(false);
      setDeleteError(explain(e));
    }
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
      <div className="pane-head settings-pane-head">
        <button type="button" className="icon-btn settings-back" aria-label="Back to chats"
          onClick={() => { location.hash = "/chats"; }}><BackIcon /></button>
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

      <h2 className="settings-head">Notifications</h2>
      <div className="settings-card">
        <label className="settings-row theme-row">
          <span className="settings-chip" aria-hidden="true"><BellIcon /></span>
          <span className="settings-row-text">
            <span>New message notifications</span>
            <small>{notificationNote}</small>
          </span>
          <input type="checkbox" role="switch" className="theme-switch" checked={notifications}
            aria-label="New message notifications" onChange={(e) => void toggleNotifications(e.target.checked)} />
        </label>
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

      <h2 className="settings-head">Chat settings</h2>
      <div className="settings-card">
        <label className="settings-row theme-row">
          <span className="settings-chip" aria-hidden="true"><ChatIcon /></span>
          <span className="settings-row-text">
            <span>Enter to send</span>
            <small>{enterSend ? "Enter sends, Shift+Enter adds a line." : "Enter adds a line, Ctrl+Enter sends."}</small>
          </span>
          <input type="checkbox" role="switch" className="theme-switch" checked={enterSend}
            aria-label="Enter to send"
            onChange={(e) => { setEnterSend(e.target.checked); localStorage.setItem("tg-enter-send", e.target.checked ? "on" : "off"); }} />
        </label>
        <div className="settings-row">
          <span className="settings-chip" aria-hidden="true"><TypeIcon /></span>
          <span className="settings-row-text">
            <span>Message text size</span>
            <small>How big messages look in chats.</small>
          </span>
          <span className="segmented" role="group" aria-label="Message text size">
            {(["small", "medium", "large"] as const).map((size) => (
              <button key={size} type="button" aria-pressed={textSize === size}
                className={textSize === size ? "segmented-item active" : "segmented-item"}
                onClick={() => changeTextSize(size)}>
                {size === "small" ? "S" : size === "medium" ? "M" : "L"}
              </button>
            ))}
          </span>
        </div>
        <label className="settings-row theme-row">
          <span className="settings-chip" aria-hidden="true"><SparklesIcon /></span>
          <span className="settings-row-text">
            <span>Animations</span>
            <small>Menu, dock and reveal motion. Off is calmer and faster.</small>
          </span>
          <input type="checkbox" role="switch" className="theme-switch" checked={animations}
            aria-label="Animations" onChange={(e) => toggleAnimations(e.target.checked)} />
        </label>
      </div>

      <h2 className="settings-head">Language</h2>
      <div className="settings-card">
        <label className="settings-row theme-row">
          <span className="settings-chip" aria-hidden="true"><GlobeIcon /></span>
          <span className="settings-row-text">
            <span>Interface language</span>
            <small>Translations are rolling out — the interface stays in English for now, and your choice is saved.</small>
          </span>
          <select className="settings-select" value={language} aria-label="Interface language"
            onChange={(e) => changeLanguage(e.target.value)}>
            <option value="en">English</option>
            <option value="hi">हिन्दी (Hindi)</option>
            <option value="mr">मराठी (Marathi)</option>
            <option value="es">Español</option>
            <option value="fr">Français</option>
            <option value="de">Deutsch</option>
            <option value="ja">日本語</option>
          </select>
        </label>
      </div>

      <h2 className="settings-head">Data &amp; storage</h2>
      <div className="settings-card">
        <div className="settings-row">
          <span className="settings-chip" aria-hidden="true"><DatabaseIcon /></span>
          <span className="settings-row-text">
            <span>Local data</span>
            <small>Theme, language, muted chats, cleared history and panel size saved on this device.</small>
          </span>
          <button type="button" className="second small" onClick={() => setConfirmClear(true)}>Clear</button>
        </div>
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
              <p>Reveal tells one person who you are in that chat. It only ever happens when you choose it.</p>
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
              <p>Find someone nearby or by name, send the first message anonymously, and reveal yourself when you're ready.</p>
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

      <button type="button" className="settings-signout settings-delete" onClick={() => setConfirmDelete(true)}>
        <span className="settings-chip danger" aria-hidden="true"><TrashIcon /></span>
        <span>Delete account</span>
      </button>

      {confirmClear && (
        <Dialog title="Clear local data?" onClose={() => setConfirmClear(false)}>
          <p>This resets theme, language, muted chats, cleared history and other preferences on this device. Your account and chats are not affected.</p>
          <button className="danger" onClick={clearLocalData}>Clear local data</button>
          <button className="second" onClick={() => setConfirmClear(false)}>Keep my settings</button>
        </Dialog>
      )}

      {confirmDelete && (
        <Dialog title="Delete your account?" onClose={() => { if (!deleting) setConfirmDelete(false); }}>
          <p>This permanently deletes your profile, your anonymous link, and every chat and message — for the other person too. It can't be undone, and signing in again would start a brand-new account.</p>
          {deleteError && <p className="problem" role="alert">{deleteError}</p>}
          <button className="danger" disabled={deleting} onClick={() => void deleteAccount()}>
            {deleting ? "Deleting…" : "Delete my account"}
          </button>
          <button className="second" disabled={deleting} onClick={() => setConfirmDelete(false)}>Keep my account</button>
        </Dialog>
      )}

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
