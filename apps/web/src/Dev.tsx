import { useState } from "react";
import { api } from "./api.ts";
import { Problem, useAction } from "./ui.tsx";

/** Only shown when the server has its developer tools on. */
export function Dev() {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  if (!open) return <button className="dev-toggle" onClick={() => setOpen(true)}>Dev tools</button>;

  return (
    <aside className="dev" aria-label="Developer tools">
      <header><strong>Dev tools</strong><button onClick={() => setOpen(false)}>Close</button></header>
      <div>
        <button disabled={busy} onClick={() => run(async () => setCode((await api.dev.code()).code ?? "none sent yet"))}>Show last login code</button>
        {code && <output>{code}</output>}
      </div>
      <Problem text={error} />
    </aside>
  );
}
