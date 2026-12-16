import { useState, type FormEvent } from "react";
import { REAL_NAME_MAX, type DistanceBand, type SearchResult, type SearchResults } from "@touch-grass/shared";
import { api } from "./api.ts";
import { Face } from "./Face.tsx";
import { Problem, useAction } from "./ui.tsx";
import { Write } from "./Write.tsx";

const bands: Record<DistanceBand, string> = { nearby: "Same city", area: "In your area", far: "Different city" };

export function Search({ goToChat }: { goToChat: (id: string) => void }) {
  const [name, setName] = useState("");
  const [found, setFound] = useState<{ for: string; results: SearchResults } | null>(null);
  const [chosen, setChosen] = useState<SearchResult | null>(null);
  const { busy, error, run } = useAction();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => setFound({ for: name.trim(), results: await api.search(name) }));
  };
  // Changes what's on screen without searching again, because searches are limited.
  const update = (id: string, change: (p: SearchResult) => SearchResult | null) => setFound((f) => f && {
    ...f, results: { ...f.results, people: f.results.people.flatMap((p) => (p.id === id ? (change(p) ?? []) : p)) },
  });
  return (
    <section className="pane search">
      <form onSubmit={submit} role="search">
        <h1>Find someone by name</h1>
        <label className="field">
          Their real name
          <input type="search" autoComplete="off" maxLength={REAL_NAME_MAX} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <Problem text={error} />
        <button className="main" disabled={busy || !name.trim()}>Search</button>
      </form>
      {!found && <p className="hint">They won't know you searched. If you write, they see a one-off username that isn't your nearby one, and not your name.</p>}
      {found?.results.people.length === 0 && (
        <p role="status">Nobody called {found.for} can be found here. People only show up if they've chosen to.</p>
      )}
      {found && found.results.people.length > 0 && (
        <ul className="people">
          {found.results.people.map((p) => (
            <li key={p.id}>
              <button onClick={() => setChosen(p)}>
                <Face person={p} />
                <span><strong>{p.name}</strong>{p.about && <span>{p.about}</span>}</span>
                {(p.distance || p.chatId) && <em>{p.chatId ? "In your chats" : bands[p.distance!]}</em>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {found?.results.more && <p className="hint">There are more matches. Add a surname to narrow it down.</p>}
      {chosen && (
        <Write target={{ kind: "people", id: chosen.id, name: chosen.name }} chatId={chosen.chatId}
          about={<div className="person"><Face person={chosen} size={72} /><div>{chosen.about && <p>{chosen.about}</p>}{chosen.distance && <p className="hint">{bands[chosen.distance]}</p>}</div></div>}
          hint="You get one message. They'll see it's from someone who searched for them, but not who you are."
          onClose={() => setChosen(null)} goToChat={goToChat}
          onSent={(chatId) => update(chosen.id, (p) => ({ ...p, chatId }))} onBlocked={() => update(chosen.id, () => null)} />
      )}
    </section>
  );
}
