import { useState } from "react";
import { api } from "./api.ts";
import { toCell } from "./location.ts";
import { Problem, useAction } from "./ui.tsx";

const places = {
  "London, Hyde Park": [51.5073, -0.1657],
  "New York, Bryant Park": [40.7536, -73.9832],
  "Bengaluru, Cubbon Park": [12.9763, 77.5929],
} as const;

/** Only shown when the server has its developer tools on. */
export function Dev({ cell, pretend, signedIn, onChanged }: { cell: string | null; pretend: (cell: string) => void; signedIn: boolean; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [count, setCount] = useState(40);
  const { busy, error, run } = useAction();
  if (!open) return <button className="dev-toggle" onClick={() => setOpen(true)}>Dev tools</button>;
  return (
    <aside className="dev" aria-label="Developer tools">
      <header><strong>Dev tools</strong><button onClick={() => setOpen(false)}>Close</button></header>
      <div>
        <button disabled={busy} onClick={() => run(async () => setCode((await api.dev.code()).code ?? "none sent yet"))}>Show last login code</button>
        {code && <output>{code}</output>}
      </div>
      {signedIn && <>
        <div>
          Pretend to be in
          {Object.entries(places).map(([name, [lat, lng]]) => <button key={name} aria-pressed={cell === toCell(lat, lng)} onClick={() => pretend(toCell(lat, lng))}>{name}</button>)}
        </div>
        <div>
          <label>Fake users <input type="number" min={0} max={300} value={count} onChange={(e) => setCount(e.target.valueAsNumber || 0)} /></label>
          <button disabled={busy || !cell} onClick={() => run(async () => { await api.dev.people(cell!, count); onChanged(); })}>Replace them all</button>
        </div>
        <button disabled={busy} onClick={() => run(api.dev.request)}>Get a request from a fake user</button>
        <p>To be two people at once, open <a href="http://bob.localhost:5190" target="_blank" rel="noreferrer">bob.localhost:5190</a> and sign in with another number.</p>
      </>}
      <Problem text={error} />
    </aside>
  );
}
