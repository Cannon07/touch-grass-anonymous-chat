import { useState, type FormEvent, type ReactNode } from "react";
import { OPENING_MAX } from "@touch-grass/shared";
import { api, type Target } from "./api.ts";
import { AnonymousAvatar } from "./Identity.tsx";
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
          <div className="preview" aria-live="polite">
            <span className="preview-label">They'll see</span>
            <span className="preview-who">
              <AnonymousAvatar name="anonymous" size={36} />
              A one-off made-up name
              <span className="hint">(generated for this chat, not your real name)</span>
            </span>
            <span className={text.trim() ? "preview-bubble" : "preview-bubble empty-bubble"}>
              {text.trim() || "Your message will appear here, exactly as they see it."}
            </span>
          </div>
          <label className="field">
            Your first message
            <textarea autoFocus rows={3} maxLength={OPENING_MAX} required value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <p className="hint">{hint} If they accept, you can reveal yourself whenever you're ready.</p>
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
