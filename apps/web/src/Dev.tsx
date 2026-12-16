import { useState } from "react";
import type { Me } from "@touch-grass/shared";
import { api } from "./api.ts";
import { Problem, useAction } from "./ui.tsx";

const cities = ["London", "New York", "Bengaluru"] as const;

/** Only shown when the server has its developer tools on. */
export function Dev({ city, onCity, signedIn, pending, onChanged }: {
  city: string | null; onCity: (me: Me) => void; signedIn: boolean; pending: boolean; onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [count, setCount] = useState(40);
  const [loaded, setLoaded] = useState(false);
  const { busy, error, run } = useAction();
  if (!open) return <button className="dev-toggle" onClick={() => setOpen(true)}>{pending ? "Dev tools: approve name" : "Dev tools"}</button>;
  return (
    <aside className="dev" aria-label="Developer tools">
      <header><strong>Dev tools</strong><button onClick={() => setOpen(false)}>Close</button></header>
      <div>
        <button disabled={busy} onClick={() => run(async () => { setLoaded(false); await api.dev.testData(); setLoaded(true); onChanged(); })}>Load sample crowd</button>
        {busy ? "Working" : loaded && <span role="status">Loaded.</span>}
      </div>
      <div>
        <button disabled={busy} onClick={() => run(async () => setCode((await api.dev.code()).code ?? "none sent yet"))}>Show last login code</button>
        {code && <output>{code}</output>}
      </div>
      {signedIn && <>
        <div>
          Pretend to be in
          {cities.map((name) => (
            <button key={name} disabled={busy} aria-pressed={city?.toLowerCase() === name.toLowerCase()}
              onClick={() => run(async () => { onCity(await api.setCity(name)); onChanged(); })}>{name}</button>
          ))}
        </div>
        <div>
          <label>Fake users <input type="number" min={0} max={300} value={count} onChange={(e) => setCount(e.target.valueAsNumber || 0)} /></label>
          <button disabled={busy || !city} onClick={() => run(async () => { await api.dev.people(city!, count); onChanged(); })}>Replace them all</button>
        </div>
        <div>
          Get a request from
          <button disabled={busy} onClick={() => run(() => api.dev.request("nearby"))}>someone nearby</button>
          <button disabled={busy} onClick={() => run(() => api.dev.request("search"))}>someone who searched for me</button>
        </div>
        {pending && <div>
          Name check
          <button disabled={busy} onClick={() => run(async () => { await api.dev.verify(true); onChanged(); })}>Approve</button>
          <button disabled={busy} onClick={() => run(async () => { await api.dev.verify(false); onChanged(); })}>Decline</button>
        </div>}
        <p>Fake people to search for: Priya Sharma, Priya Nair, Tom Okafor.</p>
        <p>To be two people at once, open this site in a private/incognito window and sign in as someone else.</p>
      </>}
      <Problem text={error} />
    </aside>
  );
}
