import { useCallback, useEffect, useRef, useState } from "react";
import type { Chat, Me } from "@touch-grass/shared";
import { api, connect, explain, Failure, subscribe } from "./api.ts";
import { ChatList, ChatView } from "./Chats.tsx";
import { Dev } from "./Dev.tsx";
import { detectCitySilently } from "./location.ts";
import { AnonymousAvatar, ChatIcon, CompassIcon, LogoMark, SearchIcon, UserIcon, Wordmark } from "./Identity.tsx";
import { Face } from "./Face.tsx";
import { Nearby } from "./Nearby.tsx";
import { Search, ToLinkDialog } from "./Search.tsx";
import { Age, NameSetup, Refused, SignIn } from "./SignUp.tsx";
import { Toast } from "./ui.tsx";
import { You } from "./You.tsx";

function useHash(): [string, string | null] {
  const read = () => location.hash.split("/").slice(1);
  const [parts, setParts] = useState(read);
  useEffect(() => {
    const update = () => setParts(read());
    addEventListener("hashchange", update);
    return () => removeEventListener("hashchange", update);
  }, []);
  return [parts[0] || "nearby", parts[1] ?? null];
}

type Session = { state: "loading" } | { state: "out" } | { state: "failed"; why: string } | { state: "in"; me: Me };

export function App() {
  const [session, setSession] = useState<Session>({ state: "loading" });
  const [chats, setChats] = useState<Chat[] | null>(null);
  const [refresh] = useState(0);
  const [toast, setToast] = useState<{ text: string } | null>(null);
  const [tab, subId] = useHash();
  const citySynced = useRef(false);

  const setMe = useCallback((me: Me) => setSession({ state: "in", me }), []);
  const loadMe = useCallback(() => {
    api.me().then(setMe, (e) =>
      setSession(e instanceof Failure && e.status === 401 ? { state: "out" } : { state: "failed", why: explain(e) }));
  }, [setMe]);
  useEffect(loadMe, [loadMe]);

  const latest = useRef(0);
  const loadChats = useCallback(() => {
    // Replies can arrive out of order, and only the newest one counts.
    const turn = ++latest.current;
    api.chats().then((c) => { if (turn === latest.current) setChats(c); }, (e) => {
      if (e instanceof Failure && e.status === 401) setSession({ state: "out" });
    });
  }, []);

  const ready = session.state === "in" && session.me.stage === "ready";
  useEffect(() => {
    if (!ready) return;
    loadChats();
    const unsubscribe = subscribe(loadChats);
    const disconnect = connect();
    return () => { unsubscribe(); disconnect(); };
  }, [ready, loadChats]);

  // Silently fill in city from IP if server headers were masked on sign-up.
  useEffect(() => {
    if (session.state !== "in" || session.me.stage !== "ready") return;
    if (session.me.city !== "Nearby" || citySynced.current) return;
    citySynced.current = true;
    detectCitySilently().then((city) => {
      if (city) return api.setCity(city).then(setMe);
    }).catch(() => {});
  }, [session, setMe]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  const showToast = useCallback((text: string) => setToast({ text }), []);
  const logOut = () => {
    api.logOut().then(() => {
      setChats(null);
      citySynced.current = false;
      location.hash = "";
      setSession({ state: "out" });
    }, (e) => showToast(explain(e)));
  };
  const unread = chats?.filter((c) => c.unread > 0).length ?? 0;
  useEffect(() => { document.title = unread ? `(${unread}) Touch Grass` : "Touch Grass"; }, [unread]);

  function screen() {
    if (session.state === "loading") return <main className="empty placeholder"><LogoMark size={56} /><p>Loading…</p></main>;
    if (session.state === "out") return <SignIn onDone={loadMe} />;
    if (session.state === "failed") {
      return <main className="empty"><p className="problem" role="alert">{session.why}</p><button className="main" onClick={loadMe}>Try again</button></main>;
    }
    const { me } = session;
    if (me.stage === "age") return <Age onMe={setMe} />;
    if (me.stage === "refused") return <Refused onLogOut={logOut} />;
    if (me.stage === "name") return <NameSetup onMe={setMe} />;

    const chatId = tab === "chats" ? subId : null;
    const toLinkId = tab === "to" ? subId : null;
    const chat = chatId ? chats?.find((c) => c.id === chatId) : undefined;
    const goToChat = (id: string) => { loadChats(); location.hash = `/chats/${id}`; };
    const tabs = [
      ["nearby", "Nearby", <CompassIcon key="nearby" />],
      ["search", "Search", <SearchIcon key="search" />],
      ["chats", "Chats", <ChatIcon key="chats" />],
      ["you", "You", <UserIcon key="you" />],
    ] as const;
    return (
      <main className={chatId ? "app in-chat" : "app"}>
        <nav className="rail" aria-label="Main">
          <a className="rail-logo" href="#/nearby" aria-label="Touch Grass home"><Wordmark size={34} /></a>
          <div className="rail-links">
            {tabs.map(([key, label, icon]) => (
              <a key={key} href={`#/${key}`} aria-current={tab === key || (key === "nearby" && tab === "to") ? "page" : undefined}>
                {icon}
                <span className="nav-label">{label}</span>
                {key === "chats" && unread > 0 && <b className="badge" aria-label={`${unread} unread`}>{unread}</b>}
              </a>
            ))}
          </div>
          <a className="rail-me" href="#/you">
            {me.profile.state === "verified" ? <Face person={me.profile} size={36} /> : <AnonymousAvatar name={me.username} size={36} />}
            <span>{me.profile.state === "verified" ? me.profile.name : me.username}</span>
          </a>
        </nav>
        <div className="side">
          {tab === "chats" ? <ChatList chats={chats} currentId={chatId} />
            : tab === "you" ? <You me={me} onMe={setMe} onLogOut={logOut} />
            : tab === "search" ? <Search linkId={me.linkId} goToChat={goToChat} />
            : <Nearby me={me} onMe={setMe} refresh={refresh} goToChat={goToChat} />}
        </div>
        <div className="detail">
          {chat ? <ChatView key={chat.id} chat={chat} me={me} reload={loadChats} leave={() => { location.hash = "/chats"; }} />
            : chatId && chats ? <div className="empty"><p>This chat is no longer available.</p><a className="second" href="#/chats">Back to chats</a></div>
            : (
              <div className="empty placeholder">
                <LogoMark size={56} />
                <strong>{tab === "chats" ? "Your chats will appear here" : "Anonymous first. Reveal when ready."}</strong>
                <p>{tab === "chats"
                  ? "Pick a chat to read it here."
                  : "Pick someone to write to — they see a made-up name until you choose to tell them who you are."}</p>
              </div>
            )}
        </div>
        {toLinkId && <ToLinkDialog linkId={toLinkId} goToChat={goToChat} onClose={() => { location.hash = "/nearby"; }} />}
      </main>
    );
  }

  const devTools = session.state === "in" ? session.me.devTools : import.meta.env.DEV || location.hostname.endsWith(".deployinn.com");
  return (
    <Toast value={showToast}>
      {screen()}
      <div className="toast" role="status">{toast && <span>{toast.text}</span>}</div>
      {devTools && <Dev />}
    </Toast>
  );
}
