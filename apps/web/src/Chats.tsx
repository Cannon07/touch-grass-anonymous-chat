import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { MESSAGE_MAX, type Chat, type Me, type Message } from "@touch-grass/shared";
import { api, explain, subscribe } from "./api.ts";
import { Avatar, nameOf } from "./Face.tsx";
import { BackIcon, BanIcon, EyeIcon, EyeOffIcon, FlagIcon, LogoMark, MoreIcon, SendIcon, SwapIcon, TrashIcon } from "./Identity.tsx";
import { Reveal, type RevealStep } from "./Reveal.tsx";
import { Dialog, Problem, Safety, useAction, useToast, when } from "./ui.tsx";

function Row({ chat, current, request = false }: { chat: Chat; current: boolean; request?: boolean }) {
  return (
    <li>
      <a className={request ? "request-row" : undefined} href={`#/chats/${chat.id}`} aria-current={current ? "page" : undefined}>
        <Avatar chat={chat} size={48} />
        <span>
          <strong>{nameOf(chat)}</strong>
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
  const requests = chats?.filter((c) => c.state === "request" && c.kind === "nearby") ?? [];
  const searched = chats?.filter((c) => c.state === "request" && c.kind === "search") ?? [];
  const rest = chats?.filter((c) => c.state !== "request") ?? [];
  return (
    <section className="pane chats">
      {chats === null && <div className="skeleton" aria-label="Loading chats"><span /><span /><span /></div>}
      {requests.length > 0 && <>
        <h2>Waiting for your answer</h2>
        <ul className="people">{requests.map((c) => <Row key={c.id} chat={c} current={c.id === currentId} request />)}</ul>
      </>}
      {searched.length > 0 && <>
        <h2>From people who looked you up</h2>
        <p className="hint">They know who you are. You don't know who they are.</p>
        <ul className="people">{searched.map((c) => <Row key={c.id} chat={c} current={c.id === currentId} request />)}</ul>
      </>}
      {requests.length + searched.length > 0 && rest.length > 0 && <h2>Your chats</h2>}
      {rest.length > 0 && <ul className="people">{rest.map((c) => <Row key={c.id} chat={c} current={c.id === currentId} />)}</ul>}
      {chats?.length === 0 && (
        <div className="empty designed">
          <LogoMark size={48} />
          <strong>No chats yet</strong>
          <p>Pick someone nearby, or message someone you know. They see a made-up name until you reveal yourself.</p>
          <div className="row">
            <a className="main small" href="#/nearby">See who's nearby</a>
            <a className="second small" href="#/search">Search by name</a>
          </div>
        </div>
      )}
    </section>
  );
}

export function ChatView({ chat, me, reload, leave }: { chat: Chat; me: Extract<Me, { stage: "ready" }>; reload: () => void; leave: () => void }) {
  const toast = useToast();
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [doing, setDoing] = useState<"report" | "block" | "delete" | RevealStep | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [notNow, setNotNow] = useState(false);
  const { busy, error, run } = useAction();
  const end = useRef<HTMLDivElement>(null);
  const menuWrap = useRef<HTMLSpanElement>(null);
  const { id, state } = chat;
  const name = nameOf(chat);

  const load = useCallback(() => {
    api.messages(id).then((m) => { setMessages(m); setLoadError(null); }, (e) => setLoadError(explain(e)));
  }, [id]);
  useEffect(load, [load, state]);
  useEffect(() => { setMenuOpen(false); }, [id]);
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === "Escape") setMenuOpen(false); };
    const onPointer = (e: PointerEvent) => {
      if (!menuWrap.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [menuOpen]);
  useEffect(() => subscribe((event) => {
    if (event.type === "connected" || event.type === "chats") load();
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
  const target = { kind: "chats", id, name } as const;

  return (
    <section className="conversation" aria-label={`Chat with ${name}`}>
      <header>
        <button className="icon-btn back" onClick={leave} aria-label="Back to chats"><BackIcon /></button>
        <Avatar chat={chat} size={40} />
        <div>
          <h1>{name}</h1>
          <span>{chat.person
            ? chat.username ? `You know who they are · here as ${chat.username}` : "You know who they are"
            : chat.username ? `Anonymous as ${chat.username}` : "Anonymous"}</span>
        </div>
        <span className="chat-menu-wrap" ref={menuWrap}>
          <button className="icon-btn" onClick={() => setMenuOpen((open) => !open)}
            aria-label="Chat options" aria-haspopup="menu" aria-expanded={menuOpen}><MoreIcon /></button>
          {menuOpen && (
            <>
              <span className="chat-menu" role="menu" aria-label={`Options for ${name}`}>
                {chat.offer === "theirs" && (
                  <button role="menuitem" onClick={() => { setMenuOpen(false); setDoing("swap"); }}>
                    <SwapIcon /> Accept their offer to swap names
                  </button>
                )}
                {state === "open" && !chat.youAreKnown && (
                  <>
                    <button role="menuitem" onClick={() => { setMenuOpen(false); setDoing("reveal"); }}>
                      <EyeIcon /> Reveal yourself
                    </button>
                    <button role="menuitem" onClick={() => { setMenuOpen(false); setDoing("offer"); }}>
                      <SwapIcon /> Offer to swap names
                    </button>
                  </>
                )}
                <button role="menuitem" className="danger-text" onClick={() => { setMenuOpen(false); setDoing("report"); }}>
                  <FlagIcon /> Report {name}
                </button>
                <button role="menuitem" className="danger-text" onClick={() => { setMenuOpen(false); setDoing("block"); }}>
                  <BanIcon /> Block {name}
                </button>
                {state === "open" && (
                  <button role="menuitem" className="danger-text" onClick={() => { setMenuOpen(false); setDoing("delete"); }}>
                    <TrashIcon /> Delete chat
                  </button>
                )}
              </span>
            </>
          )}
        </span>
      </header>
      {(state === "open" || state === "sent") && (
        chat.youAreKnown ? (
          <div className="identity-bar known">
            <EyeIcon />
            <p><strong>{name}</strong> knows who you are.</p>
          </div>
        ) : (
          <div className="identity-bar">
            <EyeOffIcon />
            <p>You're anonymous as <strong>{chat.youAre}</strong>.{state === "sent" ? " You can reveal yourself if they accept." : ` ${name} doesn't know it's you yet.`}</p>
            {state === "open" && (
              <span className="row">
                {chat.canOffer && <button className="second small" onClick={() => setDoing("offer")}>Offer to swap names</button>}
                <button className="main small reveal-btn" onClick={() => setDoing("reveal")}>Reveal</button>
              </span>
            )}
          </div>
        )
      )}
      {state === "open" && !chat.person && chat.username && chat.youAreKnown && (
        <div className="identity-bar">
          <EyeOffIcon />
          <p><strong>{chat.username}</strong> is still anonymous to you.</p>
          {chat.canOffer && <button className="second small" onClick={() => setDoing("offer")}>Offer to swap names</button>}
        </div>
      )}
      <div className="messages" role="log">
        <Problem text={loadError} />
        {messages === null && !loadError && <div className="skeleton" aria-label="Loading messages"><span /><span /></div>}
        {chat.person && chat.username && (
          <p className="system-pill">{chat.username} is {chat.person.name}</p>
        )}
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
        {chat.offer === "theirs" && !notNow && (
          <div className="offer">
            <p>{name} is offering to swap names. You'd both see who the other is.</p>
            <div className="row">
              <button className="main small" onClick={() => setDoing("swap")}>Swap names</button>
              <button className="quiet" onClick={() => setNotNow(true)}>Not now</button>
            </div>
          </div>
        )}
        {chat.offer === "mine" && (
          <div className="offer">
            <p>You offered to swap names. Nothing shows unless {name} accepts.</p>
            <button className="quiet" disabled={busy} onClick={() => run(async () => { await api.withdrawOffer(id); reload(); })}>Withdraw offer</button>
          </div>
        )}
        {state === "open" && (
          <form onSubmit={send}>
            <textarea aria-label={`Message ${name}`} placeholder="Write a message" rows={1} maxLength={MESSAGE_MAX} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} />
            <button className="send-btn" disabled={busy || !text.trim()} aria-label="Send message"><SendIcon /></button>
          </form>
        )}
        {state === "sent" && (
          <div className="request-card">
            <p><strong>Sent.</strong> You can write again if {name} accepts. Until then, you stay anonymous as {chat.youAre}.</p>
          </div>
        )}
        {state === "request" && (
          <div className="request-card">
            <p>{chat.kind === "search" ? `Someone looked you up and wants to chat anonymously as ${name}.` : `Someone nearby wants to chat anonymously as ${name}.`} Accepting lets you both keep talking. If you ignore them, they won't be told.</p>
            <div className="row">
              <button className="main" disabled={busy} onClick={() => answer("accept")}>Accept</button>
              <button className="second" disabled={busy} onClick={() => answer("ignore")}>Ignore</button>
              <button className="quiet danger-text" onClick={() => setDoing("block")}>Block</button>
            </div>
          </div>
        )}
      </footer>
      {doing === "delete" && (
        <Dialog title="Delete this chat?" onClose={() => setDoing(null)}>
          <p>It disappears for both of you, and can't be brought back.</p>
          <Problem text={error} />
          <button className="danger" disabled={busy} onClick={() => run(async () => {
            await api.remove(id);
            toast("Chat deleted");
            leave();
          })}>Delete for both of us</button>
        </Dialog>
      )}
      {(doing === "reveal" || doing === "offer" || doing === "swap") && (
        <Reveal step={doing} chat={chat} me={me} onClose={() => setDoing(null)} onDone={reload} />
      )}
      {(doing === "report" || doing === "block") && (
        <Safety target={target} doing={doing} onClose={() => setDoing(null)} onBlocked={() => { reload(); leave(); }} />
      )}
    </section>
  );
}
