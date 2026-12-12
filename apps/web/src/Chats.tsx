import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { MESSAGE_MAX, type Chat, type Message } from "@touch-grass/shared";
import { api, explain, subscribe } from "./api.ts";
import { Grass } from "./Grass.tsx";
import { Dialog, Problem, Safety, useAction, useToast, when } from "./ui.tsx";

function Row({ chat, current }: { chat: Chat; current: boolean }) {
  return (
    <li>
      <a href={`#/chats/${chat.id}`} aria-current={current ? "page" : undefined}>
        <Grass name={chat.name} size={44} />
        <span>
          <strong>{chat.name}</strong>
          <span>{chat.state === "sent" ? `Sent: ${chat.lastText}` : chat.lastText}</span>
        </span>
        <span className="aside">
          <time dateTime={chat.lastAt}>{when(chat.lastAt)}</time>
          {chat.unread > 0 && <b className="badge" aria-label={`${chat.unread} unread`}>{chat.unread}</b>}
        </span>
      </a>
    </li>
  );
}

export function ChatList({ chats, currentId }: { chats: Chat[] | null; currentId: string | null }) {
  const requests = chats?.filter((c) => c.state === "request") ?? [];
  const rest = chats?.filter((c) => c.state !== "request") ?? [];
  return (
    <section className="pane chats">
      <h1>Chats</h1>
      {requests.length > 0 && <>
        <h2>Waiting for your answer</h2>
        <ul className="people">{requests.map((c) => <Row key={c.id} chat={c} current={c.id === currentId} />)}</ul>
        {rest.length > 0 && <h2>Your chats</h2>}
      </>}
      {rest.length > 0 && <ul className="people">{rest.map((c) => <Row key={c.id} chat={c} current={c.id === currentId} />)}</ul>}
      {chats?.length === 0 && (
        <div className="empty">
          <p>No chats yet. Pick someone nearby and say hello.</p>
          <a className="main" href="#/nearby">See who's nearby</a>
        </div>
      )}
    </section>
  );
}

export function ChatView({ chat, reload, leave }: { chat: Chat; reload: () => void; leave: () => void }) {
  const toast = useToast();
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [doing, setDoing] = useState<"menu" | "report" | "block" | "delete" | null>(null);
  const { busy, error, run } = useAction();
  const end = useRef<HTMLDivElement>(null);
  const { id, state } = chat;

  const load = useCallback(() => {
    api.messages(id).then((m) => { setMessages(m); setLoadError(null); }, (e) => setLoadError(explain(e)));
  }, [id]);
  useEffect(load, [load, state]);
  useEffect(() => subscribe((event) => {
    if (event.type === "connected") load();
    if (event.type === "message" && event.chatId === id) {
      // Messages we send arrive here too, and again as the reply to the request.
      setMessages((all) => (all?.some((m) => m.id === event.message.id) ? all : [...(all ?? []), event.message]));
    }
  }), [id, load]);

  const count = messages?.length ?? 0;
  useLayoutEffect(() => {
    // Braces matter: newer browsers return a promise here, which React would take for a cleanup.
    void end.current?.scrollIntoView({ block: "end" });
  }, [count, state]);

  useEffect(() => {
    const read = () => { if (!document.hidden && chat.unread > 0) api.markRead(id).then(reload, () => {}); };
    read();
    document.addEventListener("visibilitychange", read);
    return () => document.removeEventListener("visibilitychange", read);
  }, [id, chat.unread, reload]);

  function send(e?: FormEvent) {
    e?.preventDefault();
    const body = text.trim();
    if (!body) return;
    void run(async () => {
      const message = await api.send(id, body);
      setMessages((all) => (all?.some((m) => m.id === message.id) ? all : [...(all ?? []), message]));
      setText("");
    });
  }
  function onKey(e: KeyboardEvent) {
    // Enter sends with a real keyboard. On phones it adds a line, and isComposing covers IMEs.
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia("(pointer: fine)").matches) {
      e.preventDefault();
      send();
    }
  }
  const answer = (a: "accept" | "ignore") => run(async () => {
    await api.answer(id, a);
    reload();
    if (a === "ignore") leave();
  });
  const target = { kind: "chats", id, name: chat.name } as const;

  return (
    <section className="conversation" aria-label={`Chat with ${chat.name}`}>
      <header>
        <button className="quiet back" onClick={leave}>Back</button>
        <Grass name={chat.name} size={40} />
        <div>
          <h1>{chat.name}</h1>
          <span>They know you as {chat.youAre}</span>
        </div>
        <button className="quiet" onClick={() => setDoing("menu")}>Options</button>
      </header>
      <div className="messages" role="log">
        <Problem text={loadError} />
        {messages?.map((m, i) => (
          <div key={m.id} className={m.mine ? "message mine" : "message"}>
            <p>{m.text}</p>
            {messages[i + 1]?.mine !== m.mine && <time dateTime={m.at}>{when(m.at)}</time>}
          </div>
        ))}
        <div ref={end} />
      </div>
      <footer>
        <Problem text={error} />
        {state === "open" && (
          <form onSubmit={send}>
            <textarea aria-label={`Message ${chat.name}`} placeholder="Write a message" rows={1} maxLength={MESSAGE_MAX} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} />
            <button className="main" disabled={busy || !text.trim()}>Send</button>
          </form>
        )}
        {state === "sent" && <p className="hint">Sent. You can write again if {chat.name} accepts.</p>}
        {state === "request" && <>
          <p>{chat.name} wants to chat. If you ignore them, they won't be told.</p>
          <div className="row">
            <button className="main" disabled={busy} onClick={() => answer("accept")}>Accept</button>
            <button className="second" disabled={busy} onClick={() => answer("ignore")}>Ignore</button>
            <button className="quiet" onClick={() => setDoing("block")}>Block</button>
          </div>
        </>}
      </footer>
      {doing === "menu" && (
        <Dialog title={chat.name} onClose={() => setDoing(null)}>
          <div className="menu">
            <button className="second" onClick={() => setDoing("report")}>Report {chat.name}</button>
            <button className="second" onClick={() => setDoing("block")}>Block {chat.name}</button>
            {state === "open" && <button className="second" onClick={() => setDoing("delete")}>Delete this chat</button>}
          </div>
        </Dialog>
      )}
      {doing === "delete" && (
        <Dialog title="Delete this chat?" onClose={() => setDoing(null)}>
          <p>It disappears for both of you, and can't be brought back.</p>
          <Problem text={error} />
          <button className="main" disabled={busy} onClick={() => run(async () => {
            await api.remove(id);
            toast("Chat deleted");
            leave();
          })}>Delete for both of us</button>
        </Dialog>
      )}
      {(doing === "report" || doing === "block") && (
        <Safety target={target} doing={doing} onClose={() => setDoing(null)} onBlocked={() => { reload(); leave(); }} />
      )}
    </section>
  );
}
