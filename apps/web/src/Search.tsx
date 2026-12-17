import { useEffect, useState, type FormEvent } from "react";
import { OPENING_MAX, REAL_NAME_MAX, type DistanceBand, type SearchResult, type SearchResults } from "@touch-grass/shared";
import { api, explain } from "./api.ts";
import { Face } from "./Face.tsx";
import { EyeOffIcon, LinkIcon } from "./Identity.tsx";
import { Dialog, Problem, useAction, useToast } from "./ui.tsx";
import { Write } from "./Write.tsx";

const bands: Record<DistanceBand, string> = { nearby: "Same city", area: "In your area", far: "Different city" };

interface ContactEntry {
  name?: string[];
  tel?: string[];
}
type NavigatorWithContacts = Navigator & {
  contacts?: {
    select: (props: Array<"name" | "tel">, opts?: { multiple?: boolean }) => Promise<ContactEntry[]>;
  };
};

interface UnmatchedContact {
  name: string;
  phone: string;
}

function normalisePhoneDraft(raw: string): string {
  const cleaned = raw.trim().replace(/[\s().-]/g, "");
  if (!cleaned) return "";
  return cleaned.startsWith("+") ? cleaned : `+91${cleaned.replace(/[^0-9]/g, "")}`;
}

export function Search({ linkId, goToChat }: { linkId: string; goToChat: (id: string) => void }) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [found, setFound] = useState<{ for: string; results: SearchResults } | null>(null);
  const [contactMatches, setContactMatches] = useState<{
    checked: boolean;
    source: "picker" | "number";
    lookedUpPhone?: string;
    unmatched: UnmatchedContact[];
    people: SearchResult[];
  } | null>(null);
  const [chosen, setChosen] = useState<SearchResult | null>(null);
  const [inviteTarget, setInviteTarget] = useState<UnmatchedContact | null>(null);
  const [inviteText, setInviteText] = useState("");
  const [invited, setInvited] = useState<{ target: UnmatchedContact; token: string; senderName: string } | null>(null);
  const { busy, error, run } = useAction();

  const nav = typeof navigator !== "undefined" ? (navigator as NavigatorWithContacts) : null;
  const supportsPicker = Boolean(nav?.contacts && typeof nav.contacts.select === "function");
  const shareUrl = `${location.origin}/#/to/${linkId}`;
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast("Your link copied. Send it to invite them.");
    } catch {
      toast("Copy your link from Settings to invite them");
    }
  };

  const submitName = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => setFound({ for: name.trim(), results: await api.search(name) }));
  };

  const pickContacts = () => run(async () => {
    let entries: ContactEntry[] = [];
    try {
      entries = await nav!.contacts!.select(["name", "tel"], { multiple: true });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      throw err;
    }
    const picked: UnmatchedContact[] = [];
    const seenPhones = new Set<string>();
    for (const c of entries) {
      const label = c.name?.[0]?.trim() || "Contact";
      for (const rawTel of c.tel ?? []) {
        const clean = normalisePhoneDraft(rawTel);
        if (clean && !seenPhones.has(clean)) {
          seenPhones.add(clean);
          picked.push({ name: label, phone: clean });
        }
      }
    }
    const phones = picked.map((p) => p.phone).slice(0, 100);
    if (phones.length === 0) {
      setContactMatches({ checked: true, source: "picker", unmatched: [], people: [] });
      return;
    }
    const { people } = await api.matchContacts(phones);
    setContactMatches({
      checked: true,
      source: "picker",
      unmatched: people.length === 0 ? picked.slice(0, 20) : [],
      people,
    });
    if (people.length === 1) setChosen(people[0]!);
  });

  const submitPhone = (e: FormEvent) => {
    e.preventDefault();
    const target = normalisePhoneDraft(phone);
    void run(async () => {
      const { people } = await api.matchContacts([target]);
      setContactMatches({
        checked: true,
        source: "number",
        lookedUpPhone: target,
        unmatched: people.length === 0 ? [{ name: target, phone: target }] : [],
        people,
      });
      if (people.length === 1) {
        setChosen(people[0]!);
      } else if (people.length === 0) {
        setInviteTarget({ name: target, phone: target });
        setInviteText("");
        setInvited(null);
      }
    });
  };

  const sendInvite = (e: FormEvent) => {
    e.preventDefault();
    if (!inviteTarget) return;
    void run(async () => {
      const res = await api.invitePhone(inviteTarget.phone, inviteText.trim());
      if (res.status === "opened") {
        setInviteTarget(null);
        setInvited(null);
        goToChat(res.chatId);
        return;
      }
      setInvited({ target: inviteTarget, token: res.token, senderName: res.senderName });
      setInviteTarget(null);
      setInviteText("");
    });
  };

  // Changes what's on screen without searching again, because searches are limited.
  const update = (id: string, change: (p: SearchResult) => SearchResult | null) => {
    setFound((f) => f && {
      ...f, results: { ...f.results, people: f.results.people.flatMap((p) => (p.id === id ? (change(p) ?? []) : p)) },
    });
    setContactMatches((m) => m && {
      ...m, people: m.people.flatMap((p) => (p.id === id ? (change(p) ?? []) : p)),
    });
  };

  const inviteUrl = invited ? `${location.origin}/#/i/${invited.token}` : "";
  const inviteMessage = invited
    ? `Someone wants to talk to you anonymously on Touch Grass (as ${invited.senderName}). Log in with your phone number to read their first message and reply: ${inviteUrl}`
    : "";
  const waDigits = invited ? invited.target.phone.replace(/[^0-9]/g, "") : "";

  return (
    <section className="pane search">
      <div className="pane-head">
        <h1>Search</h1>
        <p className="hint">Message someone you know. They see a made-up name, not yours.</p>
      </div>
      <div className="card contact-box">
        <h2>Message a contact anonymously</h2>
        <p className="hint">Pick from your address book or type a phone number. Only registered people match.</p>
        <p className="privacy-note"><EyeOffIcon /><span>Nobody gets notified you looked. We don't tell them you searched.</span></p>
        {supportsPicker && (
          <button type="button" className="main" disabled={busy} onClick={() => void pickContacts()}>
            Pick from contacts
          </button>
        )}
        <form className="inline-form" onSubmit={submitPhone}>
          <label className="field">
            {supportsPicker ? "Or enter a phone number (with country code)" : "Phone number, with country code"}
            <input type="tel" autoComplete="tel" placeholder="+91 98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </label>
          <Problem text={error} />
          <button className="main" disabled={busy || !phone.trim()}>Look up</button>
        </form>
        {contactMatches?.checked && contactMatches.people.length === 0 && (
          <div className="note stack">
            <p>
              {contactMatches.source === "picker"
                ? "None of those contacts are on Touch Grass yet. Pick one below to write your first message and send them a WhatsApp invite."
                : "They aren't on Touch Grass yet. Write your first anonymous message below and invite them via WhatsApp or link."}
            </p>
            {contactMatches.unmatched.length > 0 && (
              <div className="unmatched-list">
                {contactMatches.unmatched.map((u) => (
                  <button
                    key={u.phone}
                    type="button"
                    className="second small"
                    onClick={() => { setInviteTarget(u); setInviteText(""); setInvited(null); }}
                  >
                    Message {u.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {contactMatches && contactMatches.people.length > 0 && (
          <ul className="people">
            {contactMatches.people.map((p) => (
              <li key={p.id}>
                <button onClick={() => setChosen(p)}>
                  <Face person={p} size={48} />
                  <span><strong>{p.name}</strong>{p.about && <span>{p.about}</span>}</span>
                  {(p.distance || p.chatId) && <em>{p.chatId ? "In your chats" : bands[p.distance!]}</em>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <form className="card search-card" onSubmit={submitName} role="search">
        <h2>Find someone by name</h2>
        <label className="field">
          Their name
          <input type="search" autoComplete="off" maxLength={REAL_NAME_MAX} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <Problem text={error} />
        <button className="main" disabled={busy || !name.trim()}>Search</button>
      </form>
      {!found && <p className="hint search-hint">They won't know you searched. If you write, you stay anonymous until you tell them who you are.</p>}
      {found?.results.people.length === 0 && (
        <div className="note stack" role="status">
          <p>Nobody called {found.for} can be found here. They may not be on Touch Grass yet, or may have chosen not to be findable.</p>
          <button type="button" className="second small" onClick={() => void copyInvite()}>Copy your link to share</button>
        </div>
      )}
      {found && found.results.people.length > 0 && (
        <ul className="people">
          {found.results.people.map((p) => (
            <li key={p.id}>
              <button onClick={() => setChosen(p)}>
                <Face person={p} size={48} />
                <span><strong>{p.name}</strong>{p.about && <span>{p.about}</span>}</span>
                {(p.distance || p.chatId) && <em>{p.chatId ? "In your chats" : bands[p.distance!]}</em>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {found?.results.more && <p className="hint search-hint">There are more matches. Add a surname to narrow it down.</p>}
      <div className="card share-card">
        <h2><LinkIcon /> Your link</h2>
        <p className="hint">Anyone with your link can message you first. You'll see a made-up name, not theirs.</p>
        <button type="button" className="main" onClick={() => void copyInvite()}>Copy your link to share</button>
      </div>
      {chosen && (
        <Write target={{ kind: "people", id: chosen.id, name: chosen.name }} chatId={chosen.chatId}
          about={<div className="person"><Face person={chosen} size={72} /><div>{chosen.about && <p>{chosen.about}</p>}{chosen.distance && <p className="hint">{bands[chosen.distance]}</p>}</div></div>}
          hint="You get one message. They'll see it's from someone who looked them up, not who you are."
          onClose={() => setChosen(null)} goToChat={goToChat}
          onSent={(chatId) => update(chosen.id, (p) => ({ ...p, chatId }))} onBlocked={() => update(chosen.id, () => null)} />
      )}
      {inviteTarget && (
        <Dialog title={`Message ${inviteTarget.name}`} onClose={() => setInviteTarget(null)}>
          <p>They're not on Touch Grass yet. Write your first message now, and it will wait for them under a made-up name until they sign in with {inviteTarget.phone}.</p>
          <form onSubmit={sendInvite}>
            <label className="field">
              Your anonymous first message
              <textarea autoFocus rows={3} maxLength={OPENING_MAX} required placeholder="Hey, wanted to ask you something..." value={inviteText} onChange={(e) => setInviteText(e.target.value)} />
            </label>
            <Problem text={error} />
            <button className="main" disabled={busy || !inviteText.trim()}>Save message &amp; get invite</button>
          </form>
        </Dialog>
      )}
      {invited && (
        <Dialog title="Message ready for them" onClose={() => setInvited(null)}>
          <p>Your first message is waiting as <strong>{invited.senderName}</strong>. Send them this WhatsApp invite or link so they can sign in and start chatting with you:</p>
          <code className="share-url">{inviteUrl}</code>
          <div className="invite-actions">
            {waDigits && (
              <a
                className="main"
                href={`https://wa.me/${waDigits}?text=${encodeURIComponent(inviteMessage)}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Send on WhatsApp
              </a>
            )}
            <a
              className="second"
              href={`sms:${invited.target.phone}?body=${encodeURIComponent(inviteMessage)}`}
            >
              Send SMS
            </a>
            <button
              type="button"
              className="second"
              onClick={() => void navigator.clipboard.writeText(inviteMessage).then(
                () => toast("Invite message copied"),
                () => toast("Copy failed. Select the link above."),
              )}
            >
              Copy invite message
            </button>
            {canShare && (
              <button
                type="button"
                className="quiet"
                onClick={() => void navigator.share({ title: "Someone messaged you on Touch Grass", text: inviteMessage, url: inviteUrl }).catch(() => {})}
              >
                Share another way
              </button>
            )}
          </div>
          <p className="hint">Privacy tip: sending directly from your own WhatsApp or SMS shows them your account. Share the link from a neutral place or let them discover it when they join to stay completely anonymous.</p>
        </Dialog>
      )}
    </section>
  );
}

export function ToLinkDialog({ linkId, goToChat, onClose }: { linkId: string; goToChat: (id: string) => void; onClose: () => void }) {
  const [state, setState] = useState<{ loading: true } | { loading: false; person: SearchResult | null; isSelf: boolean; error?: string }>({ loading: true });

  useEffect(() => {
    let active = true;
    api.byLink(linkId).then(
      (res) => { if (active) setState({ loading: false, ...res }); },
      (err) => { if (active) setState({ loading: false, person: null, isSelf: false, error: explain(err) }); },
    );
    return () => { active = false; };
  }, [linkId]);

  if (state.loading) {
    return (
      <Dialog title="Anonymous message" onClose={onClose}>
        <p className="hint">Opening link…</p>
      </Dialog>
    );
  }
  if (state.person) {
    return (
      <Write
        target={{ kind: "people", id: state.person.id, name: state.person.name }}
        chatId={state.person.chatId}
        about={<div className="person"><Face person={state.person} size={72} /><div>{state.person.about && <p>{state.person.about}</p>}</div></div>}
        hint="You get one message. They won't know who you are unless you choose to tell them."
        onClose={onClose}
        onSent={onClose}
        onBlocked={onClose}
        goToChat={goToChat}
      />
    );
  }
  return (
    <Dialog title={state.isSelf ? "That's your link" : "Link unavailable"} onClose={onClose}>
      <p>{state.error ?? (state.isSelf
        ? "Share this link with friends so anyone can send you an anonymous message."
        : "This link isn't active or couldn't be found.")}</p>
      <button className="main" onClick={onClose}>Got it</button>
    </Dialog>
  );
}

export function InviteClaimDialog({ token, goToChat, onClose }: { token: string; goToChat: (id: string) => void; onClose: () => void }) {
  const [state, setState] = useState<{ loading: true } | { loading: false; self: boolean; error?: string }>({ loading: true });

  useEffect(() => {
    let active = true;
    api.claimInvite(token).then(
      (res) => {
        if (!active) return;
        if (res.chatId) {
          goToChat(res.chatId);
          return;
        }
        setState({ loading: false, self: res.self });
      },
      (err) => {
        if (active) setState({ loading: false, self: false, error: explain(err) });
      },
    );
    return () => { active = false; };
  }, [token, goToChat]);

  if (state.loading) {
    return (
      <Dialog title="Opening your anonymous message" onClose={onClose}>
        <p className="hint">Loading conversation…</p>
      </Dialog>
    );
  }
  return (
    <Dialog title={state.self ? "That's your invite" : "Invite unavailable"} onClose={onClose}>
      <p>{state.error ?? (state.self
        ? "You wrote this invite message. Your contact will see it once they sign up."
        : "This invite link isn't active or has already been opened.")}</p>
      <button className="main" onClick={onClose}>Got it</button>
    </Dialog>
  );
}
