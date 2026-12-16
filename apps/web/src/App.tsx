import { useCallback, useEffect, useRef, useState } from "react";
import type { Chat, DistanceBand, Me, SearchResult } from "@touch-grass/shared";
import { api, connect, explain, Failure, subscribe } from "./api.ts";
import { ChatList, ChatView } from "./Chats.tsx";
import { Dev } from "./Dev.tsx";
import { detectCitySilently } from "./location.ts";
import { AnonymousAvatar, ChatIcon, CloseIcon, CompassIcon, GearIcon, LogoMark, LogoutIcon, MenuIcon, SearchIcon, Wordmark } from "./Identity.tsx";
import { Avatar, Face, nameOf } from "./Face.tsx";
import { Nearby } from "./Nearby.tsx";
import { Search, ToLinkDialog } from "./Search.tsx";
import { Age, NameSetup, Refused, SignIn } from "./SignUp.tsx";
import { Dialog, Toast } from "./ui.tsx";
import { Write } from "./Write.tsx";
import { Settings } from "./You.tsx";

function useHash(): [string, string | null] {
  const read = () => location.hash.split("/").slice(1);
  const [parts, setParts] = useState(read);
  useEffect(() => {
    const update = () => setParts(read());
    addEventListener("hashchange", update);
    return () => removeEventListener("hashchange", update);
  }, []);
  return [parts[0] || "chats", parts[1] ?? null];
}

const bands: Record<DistanceBand, string> = { nearby: "Same city", area: "In your area", far: "Different city" };

type Ready = Extract<Me, { stage: "ready" }>;

/**
 * Telegram Web style shell: one left column (hamburger + search header above
 * the current pane, chats by default) and the conversation on the right.
 * Everything else lives in the hamburger drawer; searching people or chats
 * happens in the popup under the search bar.
 */
function Shell({ me, chats, tab, chatId, chat, unread, refresh, goToChat, loadChats, onMe, onLogOut, toLinkId }: {
  me: Ready; chats: Chat[] | null; tab: string; chatId: string | null; chat: Chat | undefined;
  unread: number; refresh: number; goToChat: (id: string) => void; loadChats: () => void;
  onMe: (me: Me) => void; onLogOut: () => void; toLinkId: string | null;
}) {
  const [drawer, setDrawer] = useState(false);
  const [confirmOut, setConfirmOut] = useState(false);
  const [query, setQuery] = useState("");
  const [popup, setPopup] = useState(false);
  const [people, setPeople] = useState<SearchResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [chosen, setChosen] = useState<SearchResult | null>(null);
  const searchTurn = useRef(0);
  const closeRef = useRef<HTMLButtonElement>(null);

  const q = query.trim().toLowerCase();
  const matchedChats = q && chats
    ? chats.filter((c) => nameOf(c).toLowerCase().includes(q) || c.lastText.toLowerCase().includes(q)).slice(0, 8)
    : [];

  // People search is debounced and rate-limited server-side, so only ask from 2 chars.
  useEffect(() => {
    const turn = ++searchTurn.current;
    if (q.length < 2) { setPeople(null); setSearching(false); return; }
    setSearching(true);
    const timer = setTimeout(() => {
      api.search(query.trim()).then(
        (res) => { if (turn === searchTurn.current) { setPeople(res.people); setSearching(false); } },
        () => { if (turn === searchTurn.current) { setPeople([]); setSearching(false); } },
      );
    }, 300);
    return () => clearTimeout(timer);
  }, [query, q.length]);

  useEffect(() => {
    if (!drawer && !popup) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setDrawer(false);
      setPopup(false);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [drawer, popup]);

  useEffect(() => { if (drawer) closeRef.current?.focus(); }, [drawer]);

  const closeSearch = () => { setQuery(""); setPopup(false); setPeople(null); };
  const go = (hash: string) => { setDrawer(false); closeSearch(); location.hash = hash; };
  const tabs = [
    ["chats", "Chats", <ChatIcon key="chats" />],
    ["nearby", "Nearby", <CompassIcon key="nearby" />],
    ["search", "Search people", <SearchIcon key="search" />],
    ["settings", "Settings", <GearIcon key="settings" />],
  ] as const;
  const displayName = me.profile.state === "verified" ? me.profile.name : me.username;

  return (
    <main className={chatId ? "app in-chat" : "app"}>
      <div className="side">
        <header className="side-head">
          <button type="button" className="icon-btn" aria-label="Open menu" aria-expanded={drawer} onClick={() => setDrawer(true)}>
            <MenuIcon />
          </button>
          <div className="search-bar">
            <SearchIcon />
            <input
              type="search" value={query} placeholder="Search people or chats" aria-label="Search people or chats"
              autoComplete="off"
              onChange={(e) => { setQuery(e.target.value); setPopup(true); }}
              onFocus={() => { if (query) setPopup(true); }}
            />
            {query && (
              <button type="button" className="search-clear" aria-label="Clear search" onClick={closeSearch}><CloseIcon /></button>
            )}
          </div>
        </header>

        {popup && q && (
          <>
            <button type="button" className="search-catcher" aria-label="Close search results" onClick={() => setPopup(false)} />
            <div className="search-popup" role="dialog" aria-label="Search results">
              {matchedChats.length > 0 && (
                <>
                  <h2>Chats</h2>
                  <ul className="people">
                    {matchedChats.map((c) => (
                      <li key={c.id}>
                        <button type="button" onClick={() => go(`/chats/${c.id}`)}>
                          <Avatar chat={c} size={44} />
                          <span><strong>{nameOf(c)}</strong><span>{c.state === "sent" ? `Sent: ${c.lastText}` : c.lastText}</span></span>
                          {c.unread > 0 && <b className="badge" aria-label={`${c.unread} unread`}>{c.unread}</b>}
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <h2>People</h2>
              {q.length < 2 && <p className="hint popup-note">Keep typing to search people by name.</p>}
              {q.length >= 2 && searching && people === null && <p className="hint popup-note">Searching…</p>}
              {people && people.length > 0 && (
                <ul className="people">
                  {people.map((person) => (
                    <li key={person.id}>
                      <button type="button" onClick={() => { setPopup(false); setChosen(person); }}>
                        <Face person={person} size={44} />
                        <span><strong>{person.name}</strong>{person.about && <span>{person.about}</span>}</span>
                        {(person.distance || person.chatId) && <em>{person.chatId ? "In your chats" : bands[person.distance!]}</em>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {q.length >= 2 && !searching && people?.length === 0 && matchedChats.length === 0 && (
                <p className="hint popup-note">No one found — they may not be on Touch Grass yet, or may have chosen not to be searchable.</p>
              )}
              {q.length >= 2 && !searching && people?.length === 0 && matchedChats.length > 0 && (
                <p className="hint popup-note">No people found by that name.</p>
              )}
            </div>
          </>
        )}

        {tab === "settings" || tab === "you" ? <Settings me={me} onMe={onMe} onLogOut={onLogOut} />
          : tab === "search" ? <Search linkId={me.linkId} goToChat={goToChat} />
          : tab === "nearby" || tab === "to" ? <Nearby me={me} onMe={onMe} refresh={refresh} goToChat={goToChat} />
          : <ChatList chats={chats} currentId={chatId} />}
      </div>

      <div className="detail">
        {chat ? <ChatView key={chat.id} chat={chat} me={me} reload={loadChats} leave={() => { location.hash = "/chats"; }} />
          : chatId && chats ? <div className="empty"><p>This chat is no longer available.</p><a className="second" href="#/chats">Back to chats</a></div>
          : (
            <div className="empty placeholder">
              <LogoMark size={56} />
              <strong>Anonymous first. Reveal when ready.</strong>
              <p>Pick a chat, or search for someone to write to — they see a made-up name until you choose to tell them who you are.</p>
            </div>
          )}
      </div>

      <div className={drawer ? "drawer-wrap open" : "drawer-wrap"} aria-hidden={!drawer}>
        <button type="button" className="drawer-backdrop" aria-label="Close menu" tabIndex={drawer ? 0 : -1} onClick={() => setDrawer(false)} />
        <nav className="drawer" aria-label="Main menu">
          <div className="drawer-head">
            <Wordmark size={34} />
            <button type="button" ref={closeRef} className="icon-btn" aria-label="Close menu" tabIndex={drawer ? 0 : -1} onClick={() => setDrawer(false)}>
              <CloseIcon />
            </button>
          </div>
          <button type="button" className="drawer-me" tabIndex={drawer ? 0 : -1} onClick={() => go("/settings")}>
            {me.profile.state === "verified" ? <Face person={me.profile} size={48} /> : <AnonymousAvatar name={me.username} size={48} />}
            <span>
              <strong>{displayName}</strong>
              <span>{me.profile.state === "verified" ? `@${me.username}` : "Anonymous nearby"}</span>
            </span>
          </button>
          <div className="drawer-links">
            {tabs.map(([key, label, icon]) => (
              <button
                key={key} type="button" tabIndex={drawer ? 0 : -1}
                aria-current={tab === key || (key === "nearby" && tab === "to") || (key === "settings" && tab === "you") ? "page" : undefined}
                onClick={() => go(`/${key}`)}
              >
                {icon}
                <span>{label}</span>
                {key === "chats" && unread > 0 && <b className="badge" aria-label={`${unread} unread`}>{unread}</b>}
              </button>
            ))}
          </div>
          <button
            type="button" className="drawer-signout" tabIndex={drawer ? 0 : -1}
            onClick={() => { setDrawer(false); setConfirmOut(true); }}
          >
            <LogoutIcon /><span>Sign out</span>
          </button>
        </nav>
      </div>

      {confirmOut && (
        <Dialog title="Sign out?" onClose={() => setConfirmOut(false)}>
          <p>You'll need a new code to sign back in. Your chats stay as they are.</p>
          <button className="danger" onClick={onLogOut}>Sign out</button>
          <button className="second" onClick={() => setConfirmOut(false)}>Stay signed in</button>
        </Dialog>
      )}
      {chosen && (
        <Write
          target={{ kind: "people", id: chosen.id, name: chosen.name }} chatId={chosen.chatId}
          about={<div className="person"><Face person={chosen} size={72} /><div>{chosen.about && <p>{chosen.about}</p>}{chosen.distance && <p className="hint">{bands[chosen.distance]}</p>}</div></div>}
          hint="You get one message. They'll see it's from someone who looked them up, not who you are."
          onClose={() => setChosen(null)} goToChat={(id) => { closeSearch(); goToChat(id); }}
          onSent={(chatId) => setPeople((all) => all?.map((person) => (person.id === chosen.id ? { ...person, chatId } : person)) ?? all)}
          onBlocked={() => setPeople((all) => all?.filter((person) => person.id !== chosen.id) ?? all)}
        />
      )}
      {toLinkId && <ToLinkDialog linkId={toLinkId} goToChat={goToChat} onClose={() => { location.hash = "/chats"; }} />}
    </main>
  );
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
    return (
      <Shell
        me={me} chats={chats} tab={tab} chatId={chatId} chat={chat} unread={unread} refresh={refresh}
        goToChat={goToChat} loadChats={loadChats} onMe={setMe} onLogOut={logOut} toLinkId={toLinkId}
      />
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
