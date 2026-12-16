import { useEffect, useState } from "react";
import { STATUS_MAX, type Me, type Nearby as NearbyList, type NearbyPerson } from "@touch-grass/shared";
import { api, explain } from "./api.ts";
import { Face } from "./Face.tsx";
import { AnonymousAvatar, LogoMark } from "./Identity.tsx";
import { Problem, useAction } from "./ui.tsx";
import { Write } from "./Write.tsx";

type Ready = Extract<Me, { stage: "ready" }>;

function Status({ me, onMe }: { me: Ready; onMe: (me: Me) => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const { busy, error, run } = useAction();
  const save = (value: string) => run(async () => {
    onMe(await api.setStatus(value));
    setEditing(false);
  });
  const displayName = me.profile.state === "verified" ? me.profile.name : me.username;
  if (!editing) {
    return (
      <div className="my-status">
        {me.profile.state === "verified" ? <Face person={me.profile} size={40} /> : <AnonymousAvatar name={me.username} size={40} />}
        <div>
          <strong>{displayName}</strong>
          <span>{me.status ?? "Say what you're up to, so people have a reason to write"}</span>
        </div>
        <button className="second small" onClick={() => { setText(me.status ?? ""); setEditing(true); }}>{me.status ? "Change" : "Set status"}</button>
      </div>
    );
  }
  return (
    <form className="my-status editing" onSubmit={(e) => { e.preventDefault(); void save(text); }}>
      <label className="field">
        What are you up to?
        <input autoFocus maxLength={STATUS_MAX} placeholder="Anyone for coffee?" value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <Problem text={error} />
      <div className="row">
        <span className="hint">{STATUS_MAX - text.length} left. Disappears after 4 hours.</span>
        <button type="button" className="quiet" onClick={() => setEditing(false)}>Cancel</button>
        <button className="main small" disabled={busy}>Save</button>
      </div>
    </form>
  );
}

export function Nearby({ me, onMe, refresh, goToChat }: {
  me: Ready; onMe: (me: Me) => void;
  /** Changes whenever the list should be fetched again. */
  refresh: number; goToChat: (id: string) => void;
}) {
  const [list, setList] = useState<NearbyList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  const [chosen, setChosen] = useState<NearbyPerson | null>(null);

  useEffect(() => {
    let current = true;
    const load = () => {
      // Being listed depends on this call, so a hidden tab quietly drops out after a while.
      if (document.hidden) return;
      api.nearby().then(
        (l) => { if (current) { setList(l); setError(null); } },
        (e) => { if (current) setError(explain(e)); });
    };
    const onShow = () => { if (!document.hidden) load(); };
    load();
    const timer = setInterval(() => { if (!document.hidden) load(); }, 30_000);
    document.addEventListener("visibilitychange", onShow);
    return () => {
      current = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [me.city, refresh, again]);


  return (
    <section className="pane nearby">
      <div className="pane-head">
        {list?.enough && list.scope === "city" && <h1>{list.total} {list.total === 1 ? "person" : "people"} in {list.city}</h1>}
        {list?.enough && list.scope === "anywhere" && <h1>{list.total} {list.total === 1 ? "person" : "people"} around</h1>}
        {(!list || !list.enough) && <h1>People {me.city !== "Nearby" ? `in ${me.city}` : "around"}</h1>}
        <p className="hint">People near you who chose to show up here. Write first, stay anonymous, reveal only if you want to.</p>
      </div>
      <Status me={me} onMe={onMe} />
      {!list && !error && <div className="skeleton" aria-label="Loading people nearby"><span /><span /><span /></div>}
      <Problem text={error} />
      {list && !list.enough && (
        <div className="empty designed">
          <LogoMark size={48} />
          <strong>{list.needed <= 1 ? "It's quiet around here" : "Almost enough people"}</strong>
          <p>{list.needed <= 1
            ? "No one else is active around here right now."
            : `We show the list once there are ${list.needed} other people around, so nobody can work out who is who.`}</p>
          <div className="row">
            <a className="main small" href="#/search">Message someone you know</a>
            <a className="second small" href="#/settings">Share your link</a>
          </div>
        </div>
      )}
      {list?.enough && (
        <ul className="people">
          {list.people.map((p) => (
            <li key={p.id}>
              <button onClick={() => setChosen(p)}>
                <Face person={p} size={48} />
                <span>
                  <strong>{p.name}</strong>
                  {(p.status || p.about) && <span>{p.status ?? p.about}</span>}
                </span>
                {p.chatId && <em>In your chats</em>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {chosen && (
        <Write
          target={{ kind: "nearby", id: chosen.id, name: chosen.name }}
          chatId={chosen.chatId}
          about={
            <div className="person">
              <Face person={chosen} size={72} />
              <div>
                {chosen.about && <p>{chosen.about}</p>}
                {chosen.status && <p className="hint">{chosen.status}</p>}
              </div>
            </div>
          }
          hint="You get one message. They won't know who you are unless you choose to tell them."
          onClose={() => setChosen(null)}
          onSent={() => setAgain((n) => n + 1)}
          onBlocked={() => setAgain((n) => n + 1)}
          goToChat={goToChat}
        />
      )}
    </section>
  );
}
