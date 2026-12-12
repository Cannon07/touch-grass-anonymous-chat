import { useEffect, useState, type FormEvent } from "react";
import { OPENING_MAX, STATUS_MAX, type Me, type Nearby as NearbyList, type NearbyPerson } from "@touch-grass/shared";
import { api, explain } from "./api.ts";
import { Grass, Meadow } from "./Grass.tsx";
import type { Place } from "./location.ts";
import { Dialog, Problem, Safety, useAction, useToast } from "./ui.tsx";

type Ready = Extract<Me, { stage: "ready" }>;

function Status({ me, onMe }: { me: Ready; onMe: (me: Me) => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const { busy, error, run } = useAction();
  const save = (value: string) => run(async () => {
    onMe(await api.setStatus(value));
    setEditing(false);
  });
  if (!editing) {
    return (
      <div className="my-status">
        <Grass name={me.username} size={40} />
        <div>
          <strong>{me.username}</strong>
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

function Person({ person, onClose, onChanged, goToChat }: {
  person: NearbyPerson; onClose: () => void; onChanged: () => void; goToChat: (id: string) => void;
}) {
  const toast = useToast();
  const [text, setText] = useState("");
  const [doing, setDoing] = useState<"report" | "block" | null>(null);
  const { busy, error, run } = useAction();
  if (doing) {
    return <Safety target={{ kind: "nearby", id: person.id, name: person.name }} doing={doing} onClose={() => setDoing(null)}
      onBlocked={() => { onClose(); onChanged(); }} />;
  }
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const { chatId, sent } = await api.open(person.id, text);
      onClose();
      onChanged();
      if (sent) toast(`Sent to ${person.name}`);
      else goToChat(chatId);
    });
  };
  return (
    <Dialog title={person.name} onClose={onClose}>
      <div className="person">
        <Grass name={person.name} size={72} />
        {person.status && <p>{person.status}</p>}
      </div>
      {person.chatId ? (
        <button className="main" onClick={() => goToChat(person.chatId!)}>Open your chat</button>
      ) : (
        <form onSubmit={submit}>
          <label className="field">
            Your first message
            <textarea autoFocus rows={3} maxLength={OPENING_MAX} required value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <p className="hint">You get one message. You can write more if they accept.</p>
          <Problem text={error} />
          <button className="main" disabled={busy || !text.trim()}>Send</button>
        </form>
      )}
      <div className="row safety">
        <button className="quiet" onClick={() => setDoing("report")}>Report</button>
        <button className="quiet" onClick={() => setDoing("block")}>Block</button>
      </div>
    </Dialog>
  );
}

export function Nearby({ me, onMe, place, locate, refresh, goToChat }: {
  me: Ready; onMe: (me: Me) => void; place: Place; locate: () => void;
  /** Changes whenever the list should be fetched again. */
  refresh: number; goToChat: (id: string) => void;
}) {
  const [list, setList] = useState<NearbyList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  const [chosen, setChosen] = useState<NearbyPerson | null>(null);
  const cell = place.state === "known" ? place.cell : null;

  useEffect(() => {
    if (!cell) return;
    let current = true;
    const load = () => {
      // Being listed depends on this call, so a hidden tab quietly drops out after a while.
      if (document.hidden) return;
      api.nearby(cell).then(
        (l) => { if (current) { setList(l); setError(null); } },
        (e) => { if (current) setError(explain(e)); });
    };
    const onShow = () => { if (!document.hidden) { locate(); load(); } };
    load();
    const timer = setInterval(() => { if (!document.hidden) locate(); load(); }, 30_000);
    document.addEventListener("visibilitychange", onShow);
    return () => {
      current = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [cell, refresh, again, locate]);

  if (!cell) {
    const blocked = place.state === "denied";
    return (
      <section className="pane nearby">
        <div className="sky"><h1>See who's nearby</h1><Meadow names={[me.username]} /></div>
        <div className="empty">
          <p>We need your location while the app is open. It's rounded to an area about 1 km across before it leaves your phone, and nobody sees how far away you are.</p>
          {blocked && <p className="problem" role="alert">Location is turned off for this site. Allow it in your browser's site settings, then try again.</p>}
          {place.state === "failed" && <p className="problem" role="alert">Your browser couldn't find your location. Check that location is on for your device, then try again.</p>}
          <button className="main" disabled={place.state === "asking"} onClick={locate}>
            {place.state === "asking" ? "Finding you" : blocked || place.state === "failed" ? "Try again" : "Use my location"}
          </button>
        </div>
      </section>
    );
  }
  return (
    <section className="pane nearby">
      <div className="sky">
        {list?.enough && <h1>{list.total} people within about {list.withinKm} km</h1>}
        {list && !list.enough && <h1>Not enough people nearby yet</h1>}
        {list && <Meadow names={list.enough ? list.people.map((p) => p.name) : [me.username]} />}
      </div>
      <Status me={me} onMe={onMe} />
      <Problem text={error} />
      {me.visibleFrom && new Date(me.visibleFrom) > new Date() && (
        <p className="note">You'll appear in other people's lists in a few minutes. The gap stops anyone matching your new name to your old one.</p>
      )}
      {list && !list.enough && (
        <div className="empty">
          <p>We show the list once there are 20 people within 10 km. With fewer, it would be too easy to work out who's who.</p>
          <p>Keep this open and the list will appear when there are enough people.</p>
        </div>
      )}
      {list?.enough && (
        <ul className="people">
          {list.people.map((p) => (
            <li key={p.id}>
              <button onClick={() => setChosen(p)}>
                <Grass name={p.name} size={44} />
                <span><strong>{p.name}</strong>{p.status && <span>{p.status}</span>}</span>
                {p.chatId && <em>In your chats</em>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {chosen && <Person person={chosen} onClose={() => setChosen(null)} onChanged={() => setAgain((n) => n + 1)} goToChat={goToChat} />}
    </section>
  );
}
