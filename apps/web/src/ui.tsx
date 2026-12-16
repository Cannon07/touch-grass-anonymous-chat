import { createContext, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { REPORT_REASONS, type ReportReason } from "@touch-grass/shared";
import { api, explain, type Target } from "./api.ts";
import { CloseIcon } from "./Identity.tsx";

export const Toast = createContext<(text: string) => void>(() => {});
export const useToast = () => useContext(Toast);

/** Runs one action at a time and keeps its error for showing next to the control. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);
  async function run(action: () => Promise<unknown>): Promise<void> {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(explain(e));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return { busy, error, run };
}

export const Problem = ({ text }: { text: string | null }) => (text ? <p className="problem" role="alert">{text}</p> : null);

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => e.target === ref.current && onClose()}>
      <div className="dialog-body">
        <header>
          <h2>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><CloseIcon /></button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

/** Report and block. `doing` picks which one is open. */
export function Safety({ target, doing, onClose, onBlocked }: {
  target: Target; doing: "report" | "block"; onClose: () => void; onBlocked: () => void;
}) {
  const toast = useToast();
  const { busy, error, run } = useAction();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState("");
  const [alsoBlock, setAlsoBlock] = useState(true);

  if (doing === "block") {
    return (
      <Dialog title={`Block ${target.name}?`} onClose={onClose}>
        <p>You won't get each other's messages, and you won't see each other under {target.kind === "people" ? "this name" : "these names or any new ones"}. They won't be told.</p>
        <p>If they also use another name here, it may still show up, but nothing you send each other will arrive. We don't tell you which name, because that would reveal who they are.</p>
        <p>You can't undo this yet.</p>
        <Problem text={error} />
        <button className="danger" disabled={busy} onClick={() => run(async () => {
          await api.block(target);
          toast(`Blocked ${target.name}`);
          onBlocked();
        })}>Block {target.name}</button>
        <button className="second" disabled={busy} onClick={onClose}>Not yet</button>
      </Dialog>
    );
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!reason) return;
    void run(async () => {
      await api.report(target, reason, note);
      if (alsoBlock) await api.block(target);
      toast(alsoBlock ? `Reported and blocked ${target.name}` : `Reported ${target.name}`);
      if (alsoBlock) onBlocked();
      else onClose();
    });
  }
  return (
    <Dialog title={`Report ${target.name}`} onClose={onClose}>
      <form onSubmit={submit}>
        <fieldset className="choices">
          <legend>What's wrong?</legend>
          {Object.entries(REPORT_REASONS).map(([key, label]) => (
            <label key={key}>
              <input type="radio" name="reason" checked={reason === key} onChange={() => setReason(key as ReportReason)} />
              {label}
            </label>
          ))}
        </fieldset>
        <label className="field">
          Anything else we should know? (optional)
          <textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <label className="check">
          <input type="checkbox" checked={alsoBlock} onChange={(e) => setAlsoBlock(e.target.checked)} />
          Block them too
        </label>
        <p className="hint">{target.kind === "chats" ? "We keep a copy of the recent messages so we can review them." : "We keep a note of who they are so we can review it."} They won't be told who reported them.</p>
        <Problem text={error} />
        <button className="danger" disabled={busy || !reason}>Send report</button>
      </form>
    </Dialog>
  );
}

export function when(iso: string): string {
  const date = new Date(iso);
  const sameDay = date.toDateString() === new Date().toDateString();
  return sameDay
    ? date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : date.toLocaleDateString([], { day: "numeric", month: "short" });
}
