import { useEffect, useState, type FormEvent } from "react";
import { REAL_NAME_MAX, type DistanceBand, type SearchResult, type SearchResults } from "@touch-grass/shared";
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

export function Search({ linkId, goToChat }: { linkId: string; goToChat: (id: string) => void }) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [found, setFound] = useState<{ for: string; results: SearchResults } | null>(null);
  const [contactMatches, setContactMatches] = useState<{ checked: boolean; source: "picker" | "number"; people: SearchResult[] } | null>(null);
  const [chosen, setChosen] = useState<SearchResult | null>(null);
  const { busy, error, run } = useAction();

  const nav = typeof navigator !== "undefined" ? (navigator as NavigatorWithContacts) : null;
  const supportsPicker = Boolean(nav?.contacts && typeof nav.contacts.select === "function");
  const shareUrl = `${location.origin}/#/to/${linkId}`;

  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast("Your link copied — send it to invite them");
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
    const phones = [...new Set(entries.flatMap((c) => c.tel ?? []).map((p) => p.trim()).filter(Boolean))].slice(0, 100);
    if (phones.length === 0) {
      setContactMatches({ checked: true, source: "picker", people: [] });
      return;
    }
    const { people } = await api.matchContacts(phones);
    setContactMatches({ checked: true, source: "picker", people });
    if (people.length === 1) setChosen(people[0]!);
  });

  const submitPhone = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const { people } = await api.matchContacts([phone]);
      setContactMatches({ checked: true, source: "number", people });
      if (people.length === 1) setChosen(people[0]!);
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

  return (
    <section className="pane search">
      <div className="pane-head">
        <h1>Search</h1>
        <p className="hint">Message someone you know — they see a made-up name, not yours.</p>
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
            {supportsPicker ? "Or enter a phone number" : "Phone number, with country code"}
            <input type="tel" autoComplete="tel" placeholder="+91 98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </label>
          <button className="main" disabled={busy || !phone.trim()}>Look up</button>
        </form>
        {contactMatches?.checked && contactMatches.people.length === 0 && (
          <div className="note stack">
            <p>{contactMatches.source === "picker" ? "None of the selected contacts are on Touch Grass yet." : "Nobody with that number is on Touch Grass yet."}</p>
            <button type="button" className="second small" onClick={() => void copyInvite()}>Copy your link to share</button>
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
