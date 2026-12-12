import { useRef, useState, type FormEvent } from "react";
import { ABOUT_MAX, REAL_NAME_MAX, type Me, type Profile } from "@touch-grass/shared";
import { api, Failure } from "./api.ts";
import { Face, toSmallJpeg } from "./Face.tsx";
import { Problem, useAction, useToast } from "./ui.tsx";

/**
 * Asks for a name to verify. When `findable` is set, sending it also agrees to be found by name,
 * so whatever is around the form has to say so. Otherwise there's a checkbox, off to start with.
 */
export function NameForm({ profile, findable, label, onMe }: {
  profile: Exclude<Profile, { state: "verified" }>; findable?: true; label: string; onMe: (me: Me) => void;
}) {
  const before = profile.state === "none" ? { name: "", about: "", willBeFindable: false } : profile;
  const [name, setName] = useState(before.name);
  const [about, setAbout] = useState(before.about);
  const [search, setSearch] = useState(findable ?? before.willBeFindable);
  const { busy, error, run } = useAction();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => onMe(await api.verify(name, about, search)));
  };
  return (
    <form onSubmit={submit}>
      <label className="field">
        Full name, as on your ID
        <input autoComplete="name" maxLength={REAL_NAME_MAX} required value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="field">
        A few words about you
        <input maxLength={ABOUT_MAX} placeholder="Plays bass in Low Tide" required={search} value={about} onChange={(e) => setAbout(e.target.value)} />
      </label>
      <p className="hint">Helps people tell you apart from others with your name.</p>
      {!findable && (
        <label className="check">
          <input type="checkbox" checked={search} onChange={(e) => setSearch(e.target.checked)} />
          Let people find me by name once it's verified
        </label>
      )}
      <Problem text={error} />
      <button className={findable ? "main" : "second"} disabled={busy}>{label}</button>
    </form>
  );
}

function Verify({ profile, onMe }: { profile: Exclude<Profile, { state: "verified" }>; onMe: (me: Me) => void }) {
  if (profile.state === "pending") {
    return <p>We're checking that you're {profile.name}. {profile.willBeFindable ? "Once that's done, people can find you by name." : "You can keep chatting in the meantime."}</p>;
  }
  return <>
    {profile.state === "declined"
      ? <p className="problem">We couldn't confirm the name {profile.name}. Check it matches your ID and try again.</p>
      : <p>Verify your name if you want to tell someone who you are, or let people find you. Nobody sees it until you choose to share it.</p>}
    <NameForm profile={profile} label="Verify my name" onMe={onMe} />
  </>;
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
