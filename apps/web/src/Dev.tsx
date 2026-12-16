import { useState } from "react";
import { TEST_ACCOUNTS } from "@touch-grass/shared";
import { api } from "./api.ts";
import { Problem, useAction } from "./ui.tsx";

/** Only shown when the server has its developer tools on. */
export function Dev() {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const { busy, error, run } = useAction();
  if (!open) return <button className="dev-toggle" onClick={() => setOpen(true)}>Dev tools</button>;

  const loadDemo = () => run(async () => {
    await api.dev.testData();
    setLoaded(true);
  });
  const signInAs = (phone: string) => run(async () => {
    try {
      await api.dev.signIn(phone);
    } catch {
      // Demo data not loaded yet — load it, then sign in.
      await api.dev.testData();
      await api.dev.signIn(phone);
    }
    location.hash = "#/chats";
    location.reload();
  });

  return (
    <aside className="dev" aria-label="Developer tools">
      <header><strong>Dev tools</strong><button onClick={() => setOpen(false)}>Close</button></header>
      <div>
        <button disabled={busy} onClick={() => void loadDemo()}>Load demo data</button>
        {busy ? <span>Working…</span> : loaded && <span role="status">Loaded. Reloading resets it.</span>}
      </div>
      <div>
        <span>Sign in as:</span>
        {TEST_ACCOUNTS.map((account) => (
          <button key={account.phone} disabled={busy} title={account.about}
            onClick={() => void signInAs(account.phone)}>
            {account.name.split(" ")[0]}
          </button>
        ))}
      </div>
      <p>Alice has a chat in every state — open one and try the ⋮ menu, reveal, and swap. Ben is chatting with Alice; Chloe is waiting on a name check.</p>
      <div>
        <button disabled={busy} onClick={() => run(async () => setCode((await api.dev.code()).code ?? "none sent yet"))}>Show last login code</button>
        {code && <output>{code}</output>}
      </div>
      <Problem text={error} />
    </aside>
  );
}
