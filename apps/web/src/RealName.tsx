import { useRef, useState, type FormEvent } from "react";
import { ABOUT_MAX, REAL_NAME_MAX, type Me, type Profile } from "@touch-grass/shared";
import { api, Failure } from "./api.ts";
import { Face, toSmallJpeg } from "./Face.tsx";
import { Problem, useAction, useToast } from "./ui.tsx";

function FallbackProfile({ onMe }: { onMe: (me: Me) => void }) {
  const [name, setName] = useState("");
  const [about, setAbout] = useState("");
  const [searchable, setSearchable] = useState(true);
  const { busy, error, run } = useAction();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => onMe(await api.completeName(name, about, searchable)));
  };
  return (
    <form onSubmit={submit}>
      <label className="field">
        Your name
        <input autoComplete="name" maxLength={REAL_NAME_MAX} required value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="field">
        A few words about you
        <input maxLength={ABOUT_MAX} placeholder="Always down for coffee" value={about} onChange={(e) => setAbout(e.target.value)} />
      </label>
      <label className="check">
        <input type="checkbox" checked={searchable} onChange={(e) => setSearchable(e.target.checked)} />
        Let friends find me by name or phone number
      </label>
      <Problem text={error} />
      <button className="main" disabled={busy || !name.trim()}>Save profile</button>
    </form>
  );
}

function Settings({ profile, onMe }: { profile: Extract<Profile, { state: "verified" }>; onMe: (me: Me) => void }) {
  const toast = useToast();
  const file = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(profile.name);
  const [about, setAbout] = useState(profile.about);
  const { busy, error, run } = useAction();

  const save = (change: Partial<{ name: string; about: string; searchable: boolean; showDistance: boolean }>, done: string) =>
    run(async () => {
      onMe(await api.updateProfile({
        name: name.trim(),
        about,
        searchable: profile.searchable,
        showDistance: profile.showDistance,
        ...change,
      }));
      toast(done);
    });

  const choosePhoto = (chosen: File | undefined) => chosen && run(async () => {
    const jpeg = await toSmallJpeg(chosen).catch(() => { throw new Failure(0, "That file can't be opened as a photo. Try another one."); });
    onMe(await api.setPhoto(jpeg));
    toast("Photo saved");
  });

  const changed = name.trim() !== profile.name || about.trim() !== profile.about;

  return (
    <div className="real">
      <div className="person">
        <Face person={profile} size={72} />
        <div>
          <h3>{profile.name}</h3>
          {profile.about && <p className="hint">{profile.about}</p>}
        </div>
      </div>
      <div className="row">
        <button className="second small" disabled={busy} onClick={() => file.current!.click()}>{profile.photo ? "Change photo" : "Add photo"}</button>
        {profile.photo && <button className="quiet" disabled={busy} onClick={() => run(async () => onMe(await api.setPhoto(null)))}>Remove photo</button>}
        <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { void choosePhoto(e.target.files?.[0]); e.target.value = ""; }} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); void save({}, "Profile saved"); }}>
        <label className="field">
          Your name
          <input autoComplete="name" maxLength={REAL_NAME_MAX} required value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          A few words about you
          <input maxLength={ABOUT_MAX} placeholder="Always down for coffee" value={about} onChange={(e) => setAbout(e.target.value)} />
        </label>
        {changed && <button className="second small" disabled={busy || !name.trim()}>Save changes</button>}
      </form>
      <Problem text={error} />
      <label className="check">
        <input type="checkbox" role="switch" disabled={busy} checked={profile.searchable}
          onChange={(e) => save({ searchable: e.target.checked }, e.target.checked ? "Friends can find you by name or number" : "Hidden from name search")} />
        <span>Let people find me by name or phone number<small>They can send you one anonymous message. You only learn who it is if they tell you.</small></span>
      </label>
      <label className="check">
        <input type="checkbox" role="switch" disabled={busy || !profile.searchable} checked={profile.showDistance}
          onChange={(e) => save({ showDistance: e.target.checked }, e.target.checked ? "Rough distance is now shown" : "Distance is hidden")} />
        <span>Show roughly how far away I am<small>Anyone who looks you up sees "Same city" or "Different city" while you're active.</small></span>
      </label>
    </div>
  );
}

export const RealName = ({ profile, onMe }: { profile: Profile; onMe: (me: Me) => void }) =>
  profile.state === "verified" ? <Settings profile={profile} onMe={onMe} /> : <FallbackProfile onMe={onMe} />;
