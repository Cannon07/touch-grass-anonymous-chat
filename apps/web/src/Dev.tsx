import { useState } from "react";
import { TEST_ACCOUNTS, TEST_PLACE } from "@touch-grass/shared";
import { api } from "./api.ts";
import { toCell } from "./location.ts";
import { Problem, useAction } from "./ui.tsx";

const places = {
  "London, Hyde Park": TEST_PLACE,
  "New York, Bryant Park": [40.7536, -73.9832],
  "Bengaluru, Cubbon Park": [12.9763, 77.5929],
} as const;

/** Only shown when the server has its developer tools on. */
export function Dev({ cell, pretend, signedIn, pending, onChanged }: { cell: string | null; pretend: (cell: string) => void; signedIn: boolean; pending: boolean; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [count, setCount] = useState(40);
  const [loaded, setLoaded] = useState(false);
  const { busy, error, run } = useAction();
  const signIn = (phone: string) => run(async () => {
    await api.dev.signIn(phone);
    pretend(toCell(...TEST_PLACE));
    // Start clean, so nothing from the previous person stays on screen.
    location.hash = "/nearby";
    location.reload();
  });
  if (!open) return <button className="dev-toggle" onClick={() => setOpen(true)}>{pending ? "Dev tools: approve name" : "Dev tools"}</button>;
  return (
    <aside className="dev" aria-label="Developer tools">
      <header><strong>Dev tools</strong><button onClick={() => setOpen(false)}>Close</button></header>
      <div>
        <button disabled={busy} onClick={() => run(async () => { setLoaded(false); await api.dev.testData(); setLoaded(true); })}>Load test data</button>
        {busy ? "Working" : loaded && <span role="status">Loaded. Sign in below.</span>}
      </div>
      <div>
        Sign in as
        {TEST_ACCOUNTS.map((t) => <button key={t.phone} disabled={busy} title={t.about} onClick={() => signIn(t.phone)}>{t.name}</button>)}
      </div>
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
        <p>To be two people at once, open <a href="http://bob.localhost:5190" target="_blank" rel="noreferrer">bob.localhost:5190</a> and sign in as someone else.</p>
      </>}
      <Problem text={error} />
    </aside>
  );
}
