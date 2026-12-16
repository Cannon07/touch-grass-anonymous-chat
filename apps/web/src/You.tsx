import { useState } from "react";
import type { Me } from "@touch-grass/shared";
import { Grass } from "./Grass.tsx";
import { RealName } from "./RealName.tsx";
import { CityForm, PickName } from "./SignUp.tsx";
import { Dialog, useToast } from "./ui.tsx";

export function You({ me, onMe, onLogOut }: { me: Extract<Me, { stage: "ready" }>; onMe: (me: Me) => void; onLogOut: () => void }) {
  const toast = useToast();
  const [changing, setChanging] = useState(false);
  const [changingCity, setChangingCity] = useState(false);
  const from = new Date(me.changeableAt);
  const locked = from > new Date();
  return (
    <section className="pane you">
      <div className="pick-name"><Grass name={me.username} size={112} /><h1>{me.username}</h1></div>
      <p>This is all people nearby can see, along with your status if you set one.</p>
      <button className="second" disabled={locked} onClick={() => setChanging(true)}>Change username</button>
      {locked && <p className="hint">You can change it again {from.toLocaleString([], { weekday: "long", hour: "numeric", minute: "2-digit" })}.</p>}
      <h2>City</h2>
      <p>Currently set to <strong>{me.city}</strong>.</p>
      <button className="second" onClick={() => setChangingCity(true)}>Change city</button>
      <h2>Your real name</h2>
      <RealName profile={me.profile} onMe={onMe} />
      <h2>What we know</h2>
      <p>You're anonymous to other people, but not to us. We can link your username to your account, and to your real name if you've verified it, if you're reported or the law requires it. Chats aren't end-to-end encrypted.</p>
      <button className="quiet" onClick={onLogOut}>Sign out</button>
      {changing && (
        <Dialog title="Change username" onClose={() => setChanging(false)}>
          <p>Your chats keep your old name, so nobody can connect the two. Your status is cleared, and you'll be out of people's lists for a few minutes.</p>
          <PickName first={null} label="Use this name" onTaken={(next) => {
            onMe(next);
            setChanging(false);
            if (next.stage === "ready") toast(`You're now ${next.username}`);
          }} />
        </Dialog>
      )}
      {changingCity && (
        <Dialog title="Change city" onClose={() => setChangingCity(false)}>
          <CityForm initial={me.city} submitLabel="Save city" onMe={(next) => {
            onMe(next);
            setChangingCity(false);
            if (next.stage === "ready") toast(`City set to ${next.city}`);
          }} />
        </Dialog>
      )}
    </section>
  );
}
