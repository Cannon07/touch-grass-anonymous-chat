import { useEffect, useState } from "react";
import { STATUS_MAX, type Me, type Nearby as NearbyList, type NearbyPerson } from "@touch-grass/shared";
import { api, explain } from "./api.ts";
import { Grass, Meadow } from "./Grass.tsx";
import { CityForm } from "./SignUp.tsx";
import { Dialog, Problem, useAction, useToast } from "./ui.tsx";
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

export function Nearby({ me, onMe, refresh, goToChat }: {
  me: Ready; onMe: (me: Me) => void;
  /** Changes whenever the list should be fetched again. */
  refresh: number; goToChat: (id: string) => void;
}) {
  const toast = useToast();
  const [list, setList] = useState<NearbyList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  const [chosen, setChosen] = useState<NearbyPerson | null>(null);
  const [changingCity, setChangingCity] = useState(false);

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
      <div className="sky">
        {list?.enough && list.scope === "city" && <h1>{list.total} {list.total === 1 ? "person" : "people"} in {list.city}</h1>}
        {list?.enough && list.scope === "anywhere" && <h1>{list.total} {list.total === 1 ? "person" : "people"} around</h1>}
        {list && !list.enough && <h1>{list.needed <= 1 ? `Nobody in ${list.city} or elsewhere yet` : `Not enough people in ${list.city} yet`}</h1>}
        {!list && <h1>People in {me.city}</h1>}
        <Meadow names={list?.enough ? list.people.map((p) => p.name) : [me.username]} />
      </div>
      <Status me={me} onMe={onMe} />
      <div className="note row">
        <span>{list?.enough && list.scope === "anywhere"
          ? <>Nobody in <strong>{me.city}</strong> yet · showing other cities</>
          : <>In <strong>{me.city}</strong></>}</span>
        <button type="button" className="quiet" onClick={() => setChangingCity(true)}>Change city</button>
      </div>
      <Problem text={error} />
      {me.visibleFrom && new Date(me.visibleFrom) > new Date() && (
        <p className="note">You'll appear in other people's lists in a few minutes. The gap stops anyone matching your new name to your old one.</p>
      )}
      {list && !list.enough && (
        <div className="empty">
          <p>{list.needed <= 1
            ? `No one else is active in ${list.city} right now.`
            : `We show the list once there are ${list.needed} other people in ${list.city}.`}</p>
          <p>Keep this open and the list will appear as soon as someone joins.</p>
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
      {chosen && (
        <Write target={{ kind: "nearby", id: chosen.id, name: chosen.name }} chatId={chosen.chatId}
          about={<div className="person"><Grass name={chosen.name} size={72} />{chosen.status && <p>{chosen.status}</p>}</div>}
          hint="You get one message. You can write more if they accept."
          onClose={() => setChosen(null)} onSent={() => setAgain((n) => n + 1)} onBlocked={() => setAgain((n) => n + 1)} goToChat={goToChat} />
      )}
      {changingCity && (
        <Dialog title="Change city" onClose={() => setChangingCity(false)}>
          <p>See people who are currently active in another city.</p>
          <CityForm initial={me.city} submitLabel="Save city" onMe={(next) => {
            onMe(next);
            setChangingCity(false);
            setAgain((n) => n + 1);
            if (next.stage === "ready") toast(`City set to ${next.city}`);
          }} />
        </Dialog>
      )}
    </section>
  );
}
