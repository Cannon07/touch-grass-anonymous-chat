import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  DEFAULT_NUDGE_TEMPLATE,
  DEFAULT_OTP_TEMPLATE,
  NUDGE_TEMPLATE_MAX,
  OTP_TEMPLATE_MAX,
  type AdminChatMessage,
  type AdminChatSummary,
  type AdminNudge,
  type AdminSettings,
  type Me,
} from "@touch-grass/shared";
import { api } from "./api.ts";
import { Problem, useAction, useToast, when } from "./ui.tsx";

export function Admin({ me, onMe }: { me: Extract<Me, { stage: "ready" }>; onMe: (me: Me) => void }) {
  const toast = useToast();
  const [section, setSection] = useState<"nudges" | "chats">("nudges");
  const [settings, setSettings] = useState<AdminSettings | null>(null);
  const [nudgeDraft, setNudgeDraft] = useState(DEFAULT_NUDGE_TEMPLATE);
  const [otpDraft, setOtpDraft] = useState(DEFAULT_OTP_TEMPLATE);
  const [nudges, setNudges] = useState<AdminNudge[] | null>(null);
  const [chats, setChats] = useState<AdminChatSummary[] | null>(null);
  const [selectedChat, setSelectedChat] = useState<AdminChatSummary | null>(null);
  const [messages, setMessages] = useState<AdminChatMessage[] | null>(null);
  const [adminKey, setAdminKey] = useState("");
  const { busy, error, run } = useAction();

  const loadData = useCallback(() => {
    if (!me.isAdmin) return;
    void run(async () => {
      const [sRes, nRes, cRes] = await Promise.all([api.admin.settings(), api.admin.nudges(), api.admin.chats()]);
      setSettings(sRes);
      setNudgeDraft(sRes.nudgeTemplate);
      setOtpDraft(sRes.otpTemplate);
      setNudges(nRes.nudges);
      setChats(cRes.chats);
    });
  }, [me.isAdmin, run]);

  useEffect(() => {
    if (me.isAdmin) loadData();
  }, [me.isAdmin, loadData]);

  const openChat = (c: AdminChatSummary) => {
    setSelectedChat(c);
    setMessages(null);
    void run(async () => {
      const res = await api.admin.messages(c.id);
      setMessages(res.messages);
    });
  };

  const decide = (id: string, action: "accept" | "reject") => {
    void run(async () => {
      const res = await api.admin.decideNudge(id, action);
      toast(res.status === "sent" ? "Nudge approved and sent" : res.status === "rejected" ? "Nudge rejected" : `Status: ${res.status}`);
      const nRes = await api.admin.nudges();
      setNudges(nRes.nudges);
    });
  };

  const toggleAutoApprove = () => {
    if (!settings) return;
    const next = !settings.autoApproveNudges;
    void run(async () => {
      const saved = await api.admin.saveSettings({ autoApproveNudges: next });
      setSettings(saved);
      toast(saved.autoApproveNudges ? "Auto-approve is on" : "Auto-approve is off");
    });
  };

  const saveNudgeTemplate = (value: string) => {
    void run(async () => {
      const saved = await api.admin.saveSettings({ nudgeTemplate: value });
      setSettings(saved);
      setNudgeDraft(saved.nudgeTemplate);
      toast("Nudge message saved");
    });
  };

  const saveOtpTemplate = (value: string) => {
    void run(async () => {
      const saved = await api.admin.saveSettings({ otpTemplate: value });
      setSettings(saved);
      setOtpDraft(saved.otpTemplate);
      toast("OTP message saved");
    });
  };

  const unlock = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const next = await api.admin.unlock(adminKey.trim());
      setAdminKey("");
      onMe(next);
      toast("Admin access unlocked");
    });
  };

  if (!me.isAdmin) {
    return (
      <section className="pane admin">
        <div className="pane-head">
          <h1>Admin panel</h1>
          <p className="hint">Moderate WhatsApp nudges and view ongoing chats.</p>
        </div>
        <form className="card admin-unlock" onSubmit={unlock}>
          <label className="field">
            Admin key
            <input type="password" autoComplete="off" placeholder="Enter ADMIN_KEY" required value={adminKey} onChange={(e) => setAdminKey(e.target.value)} />
          </label>
          <p className="hint">Phone numbers listed in ADMIN_PHONES on the server unlock automatically.</p>
          <Problem text={error} />
          <button className="main" disabled={busy || !adminKey.trim()}>Unlock admin panel</button>
        </form>
      </section>
    );
  }

  const pending = nudges?.filter((n) => n.status === "pending" || n.status === "failed") ?? [];
  const decided = nudges?.filter((n) => n.status !== "pending" && n.status !== "failed") ?? [];

  return (
    <section className="pane admin">
      <div className="pane-head admin-head">
        <div>
          <h1>Admin panel</h1>
          <p className="hint">Approve or reject WhatsApp nudges and inspect ongoing chats.</p>
        </div>
        <button type="button" className="second small" disabled={busy} onClick={loadData}>Refresh</button>
      </div>

      <div className="admin-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={section === "nudges"} className={section === "nudges" ? "main small" : "second small"} onClick={() => setSection("nudges")}>
          Nudges {pending.length > 0 ? `(${pending.length})` : ""}
        </button>
        <button type="button" role="tab" aria-selected={section === "chats"} className={section === "chats" ? "main small" : "second small"} onClick={() => setSection("chats")}>
          Ongoing chats {chats ? `(${chats.length})` : ""}
        </button>
      </div>

      <Problem text={error} />

      {section === "nudges" && (
        <div className="admin-list">
          <div className="card admin-card">
            <label className="settings-row theme-row admin-switch-row">
              <div className="settings-row-text">
                <span>Auto-approve nudges</span>
                <small>Send WhatsApp nudges right away instead of waiting in the queue</small>
              </div>
              <input
                type="checkbox"
                role="switch"
                aria-label="Auto-approve nudges"
                className="theme-switch"
                disabled={busy || !settings}
                checked={settings?.autoApproveNudges ?? false}
                onChange={toggleAutoApprove}
              />
            </label>
          </div>

          <div className="card admin-card">
            <label className="field">
              WhatsApp nudge message
              <textarea
                className="admin-textarea"
                rows={4}
                maxLength={NUDGE_TEMPLATE_MAX}
                value={nudgeDraft}
                onChange={(e) => setNudgeDraft(e.target.value)}
              />
            </label>
            <p className="hint">
              Include <code>{"{{link}}"}</code> for the invite link (optional: <code>{"{{sender}}"}</code>, <code>{"{{stop}}"}</code>).
            </p>
            {!nudgeDraft.includes("{{link}}") && (
              <p className="problem">Add <code>{"{{link}}"}</code> so recipients can open the message.</p>
            )}
            <div className="row">
              <button
                type="button"
                className="main small"
                disabled={busy || !settings || !nudgeDraft.trim() || !nudgeDraft.includes("{{link}}") || nudgeDraft.trim() === settings.nudgeTemplate}
                onClick={() => saveNudgeTemplate(nudgeDraft)}
              >
                Save nudge message
              </button>
              <button
                type="button"
                className="second small"
                disabled={busy || nudgeDraft === DEFAULT_NUDGE_TEMPLATE}
                onClick={() => { setNudgeDraft(DEFAULT_NUDGE_TEMPLATE); saveNudgeTemplate(DEFAULT_NUDGE_TEMPLATE); }}
              >
                Reset default
              </button>
            </div>
          </div>

          <div className="card admin-card">
            <label className="field">
              WhatsApp OTP login message
              <textarea
                className="admin-textarea"
                rows={2}
                maxLength={OTP_TEMPLATE_MAX}
                value={otpDraft}
                onChange={(e) => setOtpDraft(e.target.value)}
              />
            </label>
            <p className="hint">
              Include <code>{"{{code}}"}</code> for the 6-digit login code.
            </p>
            {!otpDraft.includes("{{code}}") && (
              <p className="problem">Add <code>{"{{code}}"}</code> so the user gets their login code.</p>
            )}
            <div className="row">
              <button
                type="button"
                className="main small"
                disabled={busy || !settings || !otpDraft.trim() || !otpDraft.includes("{{code}}") || otpDraft.trim() === settings.otpTemplate}
                onClick={() => saveOtpTemplate(otpDraft)}
              >
                Save OTP message
              </button>
              <button
                type="button"
                className="second small"
                disabled={busy || otpDraft === DEFAULT_OTP_TEMPLATE}
                onClick={() => { setOtpDraft(DEFAULT_OTP_TEMPLATE); saveOtpTemplate(DEFAULT_OTP_TEMPLATE); }}
              >
                Reset default
              </button>
            </div>
          </div>

          <h2>Waiting for approval ({pending.length})</h2>
          {pending.length === 0 && <p className="hint admin-empty">No pending nudges right now.</p>}
          {pending.map((n) => (
            <div key={n.id} className="card admin-card">
              <div className="admin-meta">
                <strong>{n.senderRealName ? `${n.senderRealName} (${n.senderName})` : n.senderName}</strong>
                <span>To {n.maskedPhone} · {when(n.createdAt)}</span>
              </div>
              <p className="admin-quote">{n.openingText}</p>
              {n.error && <p className="problem">{n.error}</p>}
              <div className="row">
                <button type="button" className="main small" disabled={busy} onClick={() => decide(n.id, "accept")}>
                  {n.status === "failed" ? "Retry send" : "Accept & send"}
                </button>
                <button type="button" className="danger small" disabled={busy} onClick={() => decide(n.id, "reject")}>Reject</button>
              </div>
            </div>
          ))}

          {decided.length > 0 && (
            <>
              <h2>Recent decisions</h2>
              {decided.map((n) => (
                <div key={n.id} className="card admin-card muted-card">
                  <div className="admin-meta">
                    <strong>{n.senderRealName ? `${n.senderRealName} (${n.senderName})` : n.senderName}</strong>
                    <span>{n.status.toUpperCase()} · {when(n.decidedAt ?? n.createdAt)}</span>
                  </div>
                  <p className="admin-quote">{n.openingText}</p>
                  {n.error && <p className="hint">{n.error}</p>}
                </div>
              ))}
            </>
          )}
        </div>
      )}

      {section === "chats" && (
        <div className="admin-list">
          {selectedChat && (
            <div className="card admin-transcript">
              <div className="admin-meta">
                <strong>{selectedChat.senderLabel} → {selectedChat.recipientLabel}</strong>
                <button type="button" className="quiet small" onClick={() => { setSelectedChat(null); setMessages(null); }}>Close</button>
              </div>
              <p className="hint">{selectedChat.kind} · {selectedChat.state} · {selectedChat.messageCount} messages</p>
              <div className="admin-msgs">
                {messages === null && <p className="hint">Loading messages…</p>}
                {messages?.map((m) => (
                  <div key={m.id} className="admin-msg">
                    <div className="admin-meta">
                      <strong>{m.senderLabel}</strong>
                      <span>{when(m.at)}{m.withheld ? " · blocked/withheld" : ""}</span>
                    </div>
                    <p>{m.text}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          <h2>All chats ({chats?.length ?? 0})</h2>
          {chats?.length === 0 && <p className="hint admin-empty">No chats yet.</p>}
          {chats?.map((c) => (
            <button key={c.id} type="button" className="card admin-chat-row" onClick={() => openChat(c)}>
              <div className="admin-meta">
                <strong>{c.senderLabel} → {c.recipientLabel}</strong>
                <span>{c.state} · {c.messageCount} msgs · {when(c.lastAt)}</span>
              </div>
              <p className="hint">{c.lastText || "(no messages)"}</p>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
