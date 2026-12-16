import { useEffect, useRef, useState, type FormEvent } from "react";
import { ABOUT_MAX, HANDLE_MAX, HANDLE_MIN, REAL_NAME_MAX, type Me, type Profile } from "@touch-grass/shared";
import { api, Failure } from "./api.ts";
import { Face, toSmallJpeg } from "./Face.tsx";
import { PencilIcon } from "./Identity.tsx";
import { Problem, useAction, useToast } from "./ui.tsx";

const cleanHandleInput = (value: string) =>
  value.replace(/^@+/, "").replace(/[^a-zA-Z0-9._]/g, "").toLowerCase().slice(0, HANDLE_MAX);

function FallbackProfile({ onMe }: { onMe: (me: Me) => void }) {
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [about, setAbout] = useState("");
  const [searchable, setSearchable] = useState(false);
  const { busy, error, run } = useAction();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => onMe(await api.completeName(name, username, about, searchable)));
  };
  return (
    <form onSubmit={submit}>
      <label className="field">
        Your real name
        <input autoComplete="name" maxLength={REAL_NAME_MAX} required value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <p className="hint">Use your real name — your friends won't be able to message you anonymously without it.</p>
      <label className="field">
        Username (for your personal link)
        <input autoComplete="username" autoCapitalize="none" spellCheck={false} minLength={HANDLE_MIN} maxLength={HANDLE_MAX} required value={username} onChange={(e) => setUsername(cleanHandleInput(e.target.value))} />
      </label>
      <label className="field">
        A few words about you
        <input maxLength={ABOUT_MAX} placeholder="Always down for coffee" value={about} onChange={(e) => setAbout(e.target.value)} />
      </label>
      <label className="check">
        <input type="checkbox" checked={searchable} onChange={(e) => setSearchable(e.target.checked)} />
        <span>Let friends find me by name or phone number<small>Off by default. Turn it on only if you want to be findable — you can change it later in Settings.</small></span>
      </label>
      <Problem text={error} />
      <button className="main" disabled={busy || !name.trim() || username.length < HANDLE_MIN}>Save profile</button>
    </form>
  );
}

function Settings({ profile, onMe }: { profile: Extract<Profile, { state: "verified" }>; onMe: (me: Me) => void }) {
  const toast = useToast();
  const [name, setName] = useState(profile.name);
  const [handle, setHandle] = useState(profile.handle ?? "");
  const [about, setAbout] = useState(profile.about);
  const [check, setCheck] = useState<{ forHandle: string; available: boolean; reason?: string } | null>(null);
  const { busy, error, run } = useAction();

  useEffect(() => {
    setName(profile.name);
    setHandle(profile.handle ?? "");
    setAbout(profile.about);
  }, [profile.name, profile.handle, profile.about]);

  useEffect(() => {
    const clean = handle.trim();
    if (clean.length < HANDLE_MIN || clean === (profile.handle ?? "")) {
      setCheck(null);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      api.checkHandle(clean).then(
        (res) => { if (active) setCheck({ forHandle: clean, available: res.available, reason: res.reason }); },
        () => { if (active) setCheck(null); },
      );
    }, 220);
    return () => { active = false; clearTimeout(timer); };
  }, [handle, profile.handle]);

  const save = (change: Partial<{ name: string; handle: string; about: string; searchable: boolean; showDistance: boolean }>, done: string) =>
    run(async () => {
      const nextHandle = (change.handle ?? handle).trim();
      onMe(await api.updateProfile({
        name: name.trim(),
        ...(nextHandle ? { handle: nextHandle } : {}),
        about,
        searchable: profile.searchable,
        showDistance: profile.showDistance,
        ...change,
      }));
      toast(done);
    });

  const handleChanged = handle.trim() !== (profile.handle ?? "");
  const changed = name.trim() !== profile.name || handleChanged || about.trim() !== profile.about;
  const currentCheck = check?.forHandle === handle ? check : null;

  return (
    <div className="real">
      <form onSubmit={(e) => { e.preventDefault(); void save({}, "Profile saved"); }}>
        <label className="field">
          Your real name
          <input autoComplete="name" maxLength={REAL_NAME_MAX} required value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <p className="hint">Use your real name so your friends recognize you and can message you anonymously.</p>
        <label className="field">
          Username (for your personal link)
          <input autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="sohamyedgaonkar" minLength={HANDLE_MIN} maxLength={HANDLE_MAX} value={handle} onChange={(e) => setHandle(cleanHandleInput(e.target.value))} />
        </label>
        {handle && (
          <p className="hint">
            Link: <strong>{location.host}/#/to/{handle}</strong>
            {currentCheck && (currentCheck.available ? " · Available" : ` · ${currentCheck.reason ?? "Unavailable"}`)}
          </p>
        )}
        <label className="field">
          A few words about you
          <input maxLength={ABOUT_MAX} placeholder="Always down for coffee" value={about} onChange={(e) => setAbout(e.target.value)} />
        </label>
        {changed && (
          <button className="second small" disabled={busy || !name.trim() || (handle.length > 0 && handle.length < HANDLE_MIN) || currentCheck?.available === false}>
            Save changes
          </button>
        )}
      </form>
      <Problem text={error} />
    </div>
  );
}

/** Privacy switches, saved immediately through the same profile update. */
export function PrivacyToggles({ profile, onMe }: { profile: Extract<Profile, { state: "verified" }>; onMe: (me: Me) => void }) {
  const toast = useToast();
  const { busy, error, run } = useAction();
  const save = (change: Partial<{ searchable: boolean; showDistance: boolean }>, done: string) =>
    run(async () => {
      onMe(await api.updateProfile({
        name: profile.name,
        ...(profile.handle ? { handle: profile.handle } : {}),
        about: profile.about,
        searchable: profile.searchable,
        showDistance: profile.showDistance,
        ...change,
      }));
      toast(done);
    });
  return (
    <div className="privacy-toggles">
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
      <Problem text={error} />
    </div>
  );
}

export const RealName = ({ profile, onMe }: { profile: Profile; onMe: (me: Me) => void }) =>
  profile.state === "verified" ? <Settings profile={profile} onMe={onMe} /> : <FallbackProfile onMe={onMe} />;

/** Profile avatar with a hovering pencil — click to change the photo, no separate button. */
export function ProfilePhotoEditor({ profile, onMe, size = 68 }: {
  profile: Extract<Profile, { state: "verified" }>; onMe: (me: Me) => void; size?: number;
}) {
  const toast = useToast();
  const file = useRef<HTMLInputElement>(null);
  const { busy, error, run } = useAction();
  const choosePhoto = (chosen: File | undefined) => chosen && run(async () => {
    const jpeg = await toSmallJpeg(chosen).catch(() => { throw new Failure(0, "That file can't be opened as a photo. Try another one."); });
    onMe(await api.setPhoto(jpeg));
    toast("Photo saved");
  });
  return (
    <span className="avatar-edit-wrap">
      <button type="button" className="avatar-edit" style={{ width: size, height: size }} disabled={busy}
        aria-label={profile.photo ? "Change profile photo" : "Add profile photo"}
        title={profile.photo ? "Change photo" : "Add photo"}
        onClick={() => file.current!.click()}>
        <Face person={profile} size={size} />
        <span className="avatar-edit-overlay" aria-hidden="true"><PencilIcon size={Math.round(size * 0.34)} /></span>
        <span className="avatar-edit-badge" aria-hidden="true"><PencilIcon size={13} /></span>
      </button>
      {profile.photo && (
        <button type="button" className="avatar-remove" disabled={busy} aria-label="Remove profile photo" title="Remove photo"
          onClick={() => void run(async () => { onMe(await api.setPhoto(null)); toast("Photo removed"); })}>×</button>
      )}
      <input ref={file} type="file" accept="image/*" hidden
        onChange={(e) => { void choosePhoto(e.target.files?.[0]); e.target.value = ""; }} />
      <Problem text={error} />
    </span>
  );
}
