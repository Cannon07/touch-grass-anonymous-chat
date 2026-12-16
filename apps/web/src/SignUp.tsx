import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ABOUT_MAX, HANDLE_MAX, HANDLE_MIN, REAL_NAME_MAX, type Me } from "@touch-grass/shared";
import { api } from "./api.ts";
import { Wordmark } from "./Identity.tsx";
import { detectCitySilently } from "./location.ts";
import { Problem, useAction } from "./ui.tsx";

const Page = ({ children }: { children: ReactNode }) => (
  <main className="signup">
    <div className="signup-head"><Wordmark size={40} /></div>
    <div className="signup-body">{children}</div>
  </main>
);

export function SignIn({ onDone }: { onDone: () => void }) {
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [resent, setResent] = useState(false);
  const { busy, error, run } = useAction();

  if (!sent) {
    const submit = (e: FormEvent) => {
      e.preventDefault();
      void run(async () => {
        const { signedIn } = await api.requestCode(phone);
        if (signedIn) onDone();
        else setSent(true);
      });
    };
    return (
      <Page>
        <h1>Say it first. Reveal when you're ready.</h1>
        <p className="lede">Message people nearby or anyone in your contacts anonymously. Nobody knows it's you unless you tell them.</p>
        <ol className="steps">
          <li><b>1</b><span><strong>Find someone</strong> — nearby, or by name and number.</span></li>
          <li><b>2</b><span><strong>Message anonymously</strong> — they see a made-up name, not yours.</span></li>
          <li><b>3</b><span><strong>Reveal when ready</strong> — only if and when you choose to.</span></li>
        </ol>
        <form onSubmit={submit}>
          <label className="field">
            Phone number, with country code
            <input type="tel" autoComplete="tel" placeholder="+91 98765 43210" required value={phone} onChange={(e) => setPhone(e.target.value)} />
          </label>
          <Problem text={error} />
          <button className="main" disabled={busy}>Text me a code</button>
        </form>
        <p className="hint">Other people never see your number. We use it to sign you in and match contacts privately.</p>
      </Page>
    );
  }
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await api.verifyCode(phone, code);
      onDone();
    });
  };
  const resend = () => void run(async () => {
    const { signedIn } = await api.requestCode(phone);
    if (signedIn) onDone();
    else setResent(true);
  });
  return (
    <Page>
      <h1>Enter your code</h1>
      <p>We sent six digits to {phone}.</p>
      <form onSubmit={submit}>
        <label className="field">
          Code
          <input key="code" className="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required autoFocus value={code} onChange={(e) => setCode(e.target.value)} />
        </label>
        <Problem text={error} />
        <button className="main" disabled={busy}>Sign in</button>
        {resent && <p className="hint" role="status">A new code is on its way to {phone}.</p>}
        <div className="row">
          <button type="button" className="quiet" disabled={busy} onClick={resend}>Resend code</button>
          <button type="button" className="quiet" onClick={() => { setSent(false); setCode(""); setResent(false); }}>Use a different number</button>
        </div>
      </form>
    </Page>
  );
}

export function Age({ onMe }: { onMe: (me: Me) => void }) {
  const [birthDate, setBirthDate] = useState("");
  const [agreed, setAgreed] = useState(false);
  const { busy, error, run } = useAction();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => onMe(await api.declareAge(birthDate)));
  };
  return (
    <Page>
      <h1>When were you born?</h1>
      <p>Touch Grass is for adults only. If you're 18 or over, we keep only that fact, not the date.</p>
      <form onSubmit={submit}>
        <label className="field">
          Date of birth
          <input type="date" autoComplete="bday" required value={birthDate} onChange={(e) => setBirthDate(e.target.value)} />
        </label>
        <div className="rules">
          <h2>Before you join</h2>
          <ul>
            <li>When you message someone first, you stay anonymous to them unless you reveal yourself. We can still trace an account if reported or required by law.</li>
            <li>Chats aren't end-to-end encrypted. We only open one if it's reported.</li>
            <li>No threats, harassment, or sexual content involving anyone under 18. We remove people who do this.</li>
          </ul>
        </div>
        <label className="check">
          <input type="checkbox" required checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
          I understand and agree
        </label>
        <Problem text={error} />
        <button className="main" disabled={busy}>Continue</button>
      </form>
    </Page>
  );
}

export const Refused = ({ onLogOut }: { onLogOut: () => void }) => (
  <Page>
    <h1>You need to be 18</h1>
    <p>Touch Grass is for adults only, so you can't join yet.</p>
    <button className="second" onClick={onLogOut}>Sign out</button>
  </Page>
);

function suggestHandle(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9]+/g, "")
    .toLowerCase()
    .slice(0, HANDLE_MAX);
}

function cleanHandleInput(value: string): string {
  return value.replace(/^@+/, "").replace(/[^a-zA-Z0-9._]/g, "").toLowerCase().slice(0, HANDLE_MAX);
}

export function NameSetup({ onMe }: { onMe: (me: Me) => void }) {
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [editedHandle, setEditedHandle] = useState(false);
  const [about, setAbout] = useState("");
  const [searchable, setSearchable] = useState(false);
  const [check, setCheck] = useState<{ forHandle: string; available: boolean; reason?: string } | null>(null);
  const cityRef = useRef<Promise<string | null> | null>(null);
  const { busy, error, run } = useAction();

  // Detect the user's city silently in the background with no prompt or selector.
  useEffect(() => {
    cityRef.current = detectCitySilently();
  }, []);

  useEffect(() => {
    const clean = username.trim();
    if (clean.length < HANDLE_MIN) {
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
  }, [username]);

  const onNameChange = (value: string) => {
    setName(value);
    if (!editedHandle) setUsername(suggestHandle(value));
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const city = cityRef.current
        ? await Promise.race([cityRef.current, new Promise<null>((r) => setTimeout(() => r(null), 600))])
        : null;
      onMe(await api.completeName(name, username, about, searchable, city));
    });
  };

  const currentCheck = check?.forHandle === username ? check : null;

  return (
    <Page>
      <h1>Set up your profile</h1>
      <p>Friends won't be able to find or message you anonymously unless they recognize your real name.</p>
      <form onSubmit={submit}>
        <label className="field">
          Your real name
          <input autoComplete="name" placeholder="Soham Yedgaonkar" maxLength={REAL_NAME_MAX} required autoFocus value={name} onChange={(e) => onNameChange(e.target.value)} />
        </label>
        <p className="hint">Please use your real name — your friends won't be able to message you anonymously without it.</p>
        <label className="field">
          Unique username (for your personal link)
          <input autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="sohamyedgaonkar" minLength={HANDLE_MIN} maxLength={HANDLE_MAX} required value={username}
            onChange={(e) => { setEditedHandle(true); setUsername(cleanHandleInput(e.target.value)); }} />
        </label>
        <p className="hint">
          Your link: <strong>{location.host}/#/to/{username || "yourname"}</strong>
          {currentCheck && (currentCheck.available ? " · Available" : ` · ${currentCheck.reason ?? "Unavailable"}`)}
        </p>
        <label className="field">
          A few words about you (optional)
          <input maxLength={ABOUT_MAX} placeholder="Always down for filter coffee" value={about} onChange={(e) => setAbout(e.target.value)} />
        </label>
        <label className="check">
          <input type="checkbox" checked={searchable} onChange={(e) => setSearchable(e.target.checked)} />
          <span>Let friends find me by name or phone number<small>Off by default. Turn it on only if you want to be findable — you can change it later in You.</small></span>
        </label>
        <Problem text={error} />
        <button className="main" disabled={busy || !name.trim() || username.length < HANDLE_MIN || currentCheck?.available === false}>Continue</button>
      </form>
    </Page>
  );
}
