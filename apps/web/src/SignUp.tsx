import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ABOUT_MAX, REAL_NAME_MAX, type Me } from "@touch-grass/shared";
import { api } from "./api.ts";
import { Meadow } from "./Grass.tsx";
import { detectCitySilently } from "./location.ts";
import { Problem, useAction } from "./ui.tsx";

const verge = ["mossyfox12", "shylark80", "dustyhare31", "luckywren77", "mellowowl45", "windytoad19", "quietelk62", "sunnymoth28", "boldvole93", "hazyibis50", "keenstoat14", "merrynewt66"];

const Page = ({ children }: { children: ReactNode }) => (
  <main className="signup">
    <div className="sky"><Meadow names={verge} /></div>
    <div className="signup-body">{children}</div>
  </main>
);

export function SignIn({ onDone }: { onDone: () => void }) {
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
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
        <h1>Talk to whoever's around</h1>
        <p>Message people nearby or anyone in your contacts anonymously. Nobody knows it's you unless you tell them.</p>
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
        <button type="button" className="quiet" onClick={() => { setSent(false); setCode(""); }}>Use a different number</button>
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

export function NameSetup({ onMe }: { onMe: (me: Me) => void }) {
  const [name, setName] = useState("");
  const [about, setAbout] = useState("");
  const [searchable, setSearchable] = useState(true);
  const cityRef = useRef<Promise<string | null> | null>(null);
  const { busy, error, run } = useAction();

  // Detect the user's city silently in the background with no prompt or selector.
  useEffect(() => {
    cityRef.current = detectCitySilently();
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const city = cityRef.current
        ? await Promise.race([cityRef.current, new Promise<null>((r) => setTimeout(() => r(null), 600))])
        : null;
      onMe(await api.completeName(name, about, searchable, city));
    });
  };

  return (
    <Page>
      <h1>What's your name?</h1>
      <p>People nearby see your name so they know who's around. When you message someone first, you stay anonymous until you choose to tell them who you are.</p>
      <form onSubmit={submit}>
        <label className="field">
          Your name
          <input autoComplete="name" placeholder="Maya Patel" maxLength={REAL_NAME_MAX} required autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          A few words about you (optional)
          <input maxLength={ABOUT_MAX} placeholder="Always down for filter coffee" value={about} onChange={(e) => setAbout(e.target.value)} />
        </label>
        <label className="check">
          <input type="checkbox" checked={searchable} onChange={(e) => setSearchable(e.target.checked)} />
          Let friends find me by name or phone number
        </label>
        <Problem text={error} />
        <button className="main" disabled={busy || !name.trim()}>Continue</button>
      </form>
    </Page>
  );
}
