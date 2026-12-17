import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ABOUT_MAX, HANDLE_MAX, HANDLE_MIN, REAL_NAME_MAX, type Me } from "@touch-grass/shared";
import { api } from "./api.ts";
import { EyeOffIcon, LogoMark, Wordmark } from "./Identity.tsx";
import { detectCitySilently } from "./location.ts";
import { Dialog, Problem, useAction } from "./ui.tsx";

const Page = ({ children }: { children: ReactNode }) => (
  <main className="signup-wrap">
    <div className="signup">
      <div className="signup-head"><Wordmark size={40} /></div>
      <div className="signup-body">{children}</div>
    </div>
  </main>
);

/** The landing page: pitch on the left, sign-in card on the right (stacked on phones). */
function Landing({ children }: { children: ReactNode }) {
  const [legal, setLegal] = useState<"terms" | "privacy" | null>(null);
  return (
    <main className="landing">
      <section className="landing-copy">
        <LogoMark size={52} />
        <h1>Say it first.<br />Reveal when you're ready.</h1>
        <p className="lede">Message someone you know: a friend, a colleague, someone from the meetup. They see a made-up name. You decide if they ever learn yours.</p>
        <ol className="steps">
          <li><b>01</b><span><strong>Find someone</strong> nearby, or by name</span></li>
          <li><b>02</b><span><strong>Send one message</strong> anonymously, with consent</span></li>
          <li><b>03</b><span><strong>Reveal</strong> only if and when you want to</span></li>
        </ol>
      </section>
      <section className="landing-side">
        <div className="landing-card">
          {children}
          <p className="legal">By continuing you agree to our{" "}
            <button type="button" onClick={() => setLegal("terms")}>Terms</button> and{" "}
            <button type="button" onClick={() => setLegal("privacy")}>Privacy Policy</button>.
          </p>
        </div>
      </section>
      {legal && (
        <Dialog title={legal === "terms" ? "Terms" : "Privacy Policy"} onClose={() => setLegal(null)}>
          {legal === "terms" ? (
            <>
              <p>Touch Grass is for adults only. No threats, harassment, or sexual content involving anyone under 18. We remove people who do this.</p>
              <p>When you message someone first, you stay anonymous to them unless you reveal yourself. We can still trace an account if reported or required by law.</p>
            </>
          ) : (
            <>
              <p>Your phone number is never shown to anyone. We use it to sign you in and match contacts privately.</p>
              <p>Chats aren't end-to-end encrypted. We only open one if it's reported.</p>
            </>
          )}
          <button className="main" onClick={() => setLegal(null)}>Got it</button>
        </Dialog>
      )}
    </main>
  );
}

export function SignIn({ onDone }: { onDone: () => void }) {
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [resent, setResent] = useState(false);
  const [inviteSender, setInviteSender] = useState<string | null>(null);
  const { busy, error, run } = useAction();

  useEffect(() => {
    const match = /^#\/i\/([^/]+)$/.exec(location.hash);
    if (!match?.[1]) return;
    let active = true;
    api.previewInvite(match[1]).then(
      (res) => { if (active && res.exists && !res.claimed && res.senderName) setInviteSender(res.senderName); },
      () => {},
    );
    return () => { active = false; };
  }, []);

  // The card shows +91; a number typed with its own country code is used as-is.
  const fullPhone = phone.trim().startsWith("+") ? phone.trim() : `+91${phone.replace(/[^0-9]/g, "")}`;
  if (!sent) {
    const submit = (e: FormEvent) => {
      e.preventDefault();
      void run(async () => {
        const { signedIn } = await api.requestCode(fullPhone);
        if (signedIn) onDone();
        else setSent(true);
      });
    };
    return (
      <Landing>
        <h2>Welcome</h2>
        {inviteSender && (
          <p className="invite-banner">
            <strong>{inviteSender}</strong> left an anonymous first message for you. Sign in to read it and reply.
          </p>
        )}
        <p className="hint">We'll text you a code. Your number is never shown to anyone.</p>
        <form onSubmit={submit}>
          <label className="phone-field">
            <span aria-hidden="true">+91</span>
            <input type="tel" autoComplete="tel" aria-label="Phone number" placeholder="Phone number" required value={phone} onChange={(e) => setPhone(e.target.value)} />
          </label>
          <Problem text={error} />
          <button className="main" disabled={busy || phone.replace(/[^0-9]/g, "").length < 7}>Continue</button>
        </form>
        <p className="anon-note"><EyeOffIcon /><span>You'll appear as a made-up name like <strong>fleetraven499</strong> until you reveal yourself.</span></p>
      </Landing>
    );
  }
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await api.verifyCode(fullPhone, code);
      onDone();
    });
  };
  const resend = () => void run(async () => {
    const { signedIn } = await api.requestCode(fullPhone);
    if (signedIn) onDone();
    else setResent(true);
  });
  return (
    <Landing>
      <h2>Enter your code</h2>
      <p className="hint">We sent six digits to {fullPhone}.</p>
      <form onSubmit={submit}>
        <label className="field">
          Code
          <input key="code" className="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required autoFocus value={code} onChange={(e) => setCode(e.target.value)} />
        </label>
        <Problem text={error} />
        <button className="main" disabled={busy}>Sign in</button>
        {resent && <p className="hint" role="status">A new code is on its way to {fullPhone}.</p>}
        <div className="row">
          <button type="button" className="quiet" disabled={busy} onClick={resend}>Resend code</button>
          <button type="button" className="quiet" onClick={() => { setSent(false); setCode(""); setResent(false); }}>Use a different number</button>
        </div>
      </form>
    </Landing>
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
          <input autoComplete="name" placeholder="Your name" maxLength={REAL_NAME_MAX} required autoFocus value={name} onChange={(e) => onNameChange(e.target.value)} />
        </label>
        <p className="hint">Please use your real name, or your friends won't be able to message you anonymously.</p>
        <label className="field">
          Unique username (for your personal link)
          <input autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="username" minLength={HANDLE_MIN} maxLength={HANDLE_MAX} required value={username}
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
          <span>Let friends find me by name or phone number<small>Off by default. Turn it on only if you want to be findable. You can change it later in Settings.</small></span>
        </label>
        <Problem text={error} />
        <button className="main" disabled={busy || !name.trim() || username.length < HANDLE_MIN || currentCheck?.available === false}>Continue</button>
      </form>
    </Page>
  );
}
