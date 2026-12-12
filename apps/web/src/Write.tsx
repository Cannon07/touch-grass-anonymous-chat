import { useState, type FormEvent, type ReactNode } from "react";
import { OPENING_MAX } from "@touch-grass/shared";
import { api, type Target } from "./api.ts";
import { Dialog, Problem, Safety, useAction, useToast } from "./ui.tsx";

/** Writing the one opening message, to someone nearby or someone found by name. */
export function Write({ target, chatId, about, hint, onClose, onSent, onBlocked, goToChat }: {
  target: Target & { kind: "nearby" | "people" }; chatId: string | null; about: ReactNode; hint: string;
  onClose: () => void; onSent: (chatId: string) => void; onBlocked: () => void; goToChat: (id: string) => void;
}) {
  const toast = useToast();
  const [text, setText] = useState("");
  const [doing, setDoing] = useState<"report" | "block" | null>(null);
  const { busy, error, run } = useAction();
  if (doing) {
    return <Safety target={target} doing={doing} onClose={() => setDoing(null)} onBlocked={() => { onClose(); onBlocked(); }} />;
  }
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const { chatId, sent } = await api.open(target, text);
      onClose();
      onSent(chatId);
      if (sent) toast(`Sent to ${target.name}`);
      else goToChat(chatId);
    });
  };
  return (
    <Dialog title={target.name} onClose={onClose}>
      {about}
      {chatId ? (
        <button className="main" onClick={() => goToChat(chatId)}>Open your chat</button>
      ) : (
        <form onSubmit={submit}>
          <label className="field">
            Your first message
            <textarea autoFocus rows={3} maxLength={OPENING_MAX} required value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <p className="hint">{hint}</p>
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
