import { useRef, useState, type FormEvent } from "react";
import { ABOUT_MAX, REAL_NAME_MAX, type Me, type Profile } from "@touch-grass/shared";
import { api, Failure } from "./api.ts";
import { Face, toSmallJpeg } from "./Face.tsx";
import { Problem, useAction, useToast } from "./ui.tsx";

function Verify({ profile, onMe }: { profile: Exclude<Profile, { state: "verified" }>; onMe: (me: Me) => void }) {
  const [name, setName] = useState(profile.state === "none" ? "" : profile.name);
  const { busy, error, run } = useAction();
  if (profile.state === "pending") return <p>We're checking that you're {profile.name}. You can keep chatting in the meantime.</p>;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => onMe(await api.verify(name)));
  };
  return (
    <form onSubmit={submit}>
      {profile.state === "declined"
        ? <p className="problem">We couldn't confirm the name {profile.name}. Check it matches your ID and try again.</p>
        : <p>Verify your name if you want to tell someone who you are, or let people find you. Nobody sees it until you choose to share it.</p>}
      <label className="field">
        Full name, as on your ID
        <input autoComplete="name" maxLength={REAL_NAME_MAX} required value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <Problem text={error} />
      <button className="second" disabled={busy}>Verify my name</button>
    </form>
  );
}

function Settings({ profile, onMe }: { profile: Extract<Profile, { state: "verified" }>; onMe: (me: Me) => void }) {
  const toast = useToast();
  const file = useRef<HTMLInputElement>(null);
  const [about, setAbout] = useState(profile.about);
  const { busy, error, run } = useAction();
  const save = (change: Partial<{ about: string; searchable: boolean; showDistance: boolean }>, done: string) =>
    run(async () => {
      onMe(await api.updateProfile({ about, searchable: profile.searchable, showDistance: profile.showDistance, ...change }));
      toast(done);
    });
  const choosePhoto = (chosen: File | undefined) => chosen && run(async () => {
    const jpeg = await toSmallJpeg(chosen).catch(() => { throw new Failure(0, "That file can't be opened as a photo. Try another one."); });
    onMe(await api.setPhoto(jpeg));
    toast("Photo saved");
  });
  return (
    <div className="real">
      <div className="person"><Face person={profile} size={72} /><div><h3>{profile.name}</h3><p className="hint">Verified</p></div></div>
      <div className="row">
        <button className="second small" disabled={busy} onClick={() => file.current!.click()}>{profile.photo ? "Change photo" : "Add photo"}</button>
        {profile.photo && <button className="quiet" disabled={busy} onClick={() => run(async () => onMe(await api.setPhoto(null)))}>Remove photo</button>}
        <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { void choosePhoto(e.target.files?.[0]); e.target.value = ""; }} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); void save({}, "Saved"); }}>
        <label className="field">
          A few words about you
          <input maxLength={ABOUT_MAX} placeholder="Plays bass in Low Tide" value={about} onChange={(e) => setAbout(e.target.value)} />
        </label>
        <p className="hint">Helps people tell you apart from others with your name.</p>
        {about.trim() !== profile.about && <button className="second small" disabled={busy}>Save</button>}
      </form>
      <Problem text={error} />
      <label className="check">
        <input type="checkbox" role="switch" disabled={busy} checked={profile.searchable}
          onChange={(e) => save({ searchable: e.target.checked }, e.target.checked ? "People can now find you by name" : "You can't be found by name any more")} />
        <span>Let people find me by name<small>They can send you one anonymous message. They never see your username.</small></span>
      </label>
      <label className="check">
        <input type="checkbox" role="switch" disabled={busy || !profile.searchable} checked={profile.showDistance}
          onChange={(e) => save({ showDistance: e.target.checked }, e.target.checked ? "Rough distance is now shown" : "Distance is hidden")} />
        <span>Show roughly how far away I am<small>Anyone who finds you sees "Nearby", "In your area" or "Far away" while you're using the app. They could be anonymous, so leave this off if you're unsure.</small></span>
      </label>
    </div>
  );
}

export const RealName = ({ profile, onMe }: { profile: Profile; onMe: (me: Me) => void }) =>
  profile.state === "verified" ? <Settings profile={profile} onMe={onMe} /> : <Verify key={profile.state} profile={profile} onMe={onMe} />;
