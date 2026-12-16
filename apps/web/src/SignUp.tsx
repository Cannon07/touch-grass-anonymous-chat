import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { CITY_MAX, type Me } from "@touch-grass/shared";
import { api } from "./api.ts";
import { Grass, Meadow } from "./Grass.tsx";
import { detectCityFromBrowser } from "./location.ts";
import { NameForm } from "./RealName.tsx";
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
        <p>Chat with people near you under a made-up name. Nobody learns who you are unless you tell them.</p>
        <form onSubmit={submit}>
          <label className="field">
            Phone number, with country code
            <input type="tel" autoComplete="tel" placeholder="+44 7700 900123" required value={phone} onChange={(e) => setPhone(e.target.value)} />
          </label>
          <Problem text={error} />
          <button className="main" disabled={busy}>Text me a code</button>
        </form>
        <p className="hint">Other people never see your number. We use it to sign you in and to keep out people we've banned.</p>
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
            <li>You're anonymous to other people, but not to us. We can link your username to your account if you're reported or the law requires it.</li>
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

/** The shuffle control, used when joining and when changing username. */
export function PickName({ first, label, onTaken }: { first: string | null; label: string; onTaken: (me: Me) => void }) {
  const [name, setName] = useState(first);
  const { busy, error, run } = useAction();
  const shuffle = () => run(async () => setName((await api.shuffle()).candidate));
  return (
    <div className="pick">
      {name && <div className="pick-name" aria-live="polite"><Grass name={name} size={84} /><strong>{name}</strong></div>}
      <Problem text={error} />
      <button type="button" className="second" disabled={busy} onClick={shuffle}>Shuffle</button>
      {name && <button type="button" className="main" disabled={busy} onClick={() => run(async () => onTaken(await api.takeUsername()))}>{label}</button>}
    </div>
  );
}

export const Username = ({ candidate, onMe }: { candidate: string; onMe: (me: Me) => void }) => (
  <Page>
    <h1>This is you</h1>
    <p>People nearby see this name and its plant, nothing else. You can change it once a day.</p>
    <PickName first={candidate} label="Use this name" onTaken={onMe} />
  </Page>
);

export function CityForm({ initial = "", submitLabel = "Continue", onMe }: {
  initial?: string; submitLabel?: string; onMe: (me: Me) => void;
}) {
  const [city, setCity] = useState(initial);
  const [detecting, setDetecting] = useState(!initial);
  const [hint, setHint] = useState<string | null>(null);
  const { busy, error, run } = useAction();

  useEffect(() => {
    if (initial) return;
    let active = true;
    api.detectCity().then(
      (res) => {
        if (!active) return;
        setDetecting(false);
        if (res.city) {
          setCity((c) => c || res.city!);
          setHint(`Detected ${res.city}. You can confirm or change it below.`);
        }
      },
      () => { if (active) setDetecting(false); },
    );
    return () => { active = false; };
  }, [initial]);

  const detectGps = () => run(async () => {
    const found = await detectCityFromBrowser();
    setCity(found);
    setHint(`Detected ${found} from your device location.`);
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => onMe(await api.setCity(city)));
  };

  return (
    <form onSubmit={submit}>
      <label className="field">
        City
        <input
          autoComplete="address-level2"
          placeholder={detecting ? "Detecting your city..." : "e.g. Bengaluru"}
          maxLength={CITY_MAX}
          required
          value={city}
          onChange={(e) => setCity(e.target.value)}
        />
      </label>
      {hint && <p className="hint" role="status">{hint}</p>}
      <Problem text={error} />
      <div className="row">
        <button className="main" disabled={busy || !city.trim()}>{city.trim() && submitLabel === "Continue" ? `Join in ${city.trim()}` : submitLabel}</button>
        <button type="button" className="second" disabled={busy} onClick={detectGps}>Detect with GPS</button>
      </div>
    </form>
  );
}

export const City = ({ onMe }: { onMe: (me: Me) => void }) => (
  <Page>
    <h1>Where are you based?</h1>
    <p>You'll see people active in the same city. Nobody ever sees your exact address or coordinates.</p>
    <CityForm onMe={onMe} />
  </Page>
);

/** The last step of signing up. Skipping it loses nothing: the same form is under You. */
export const FindMe = ({ onMe, onSkip }: { onMe: (me: Me) => void; onSkip: () => void }) => (
  <Page>
    <h1>Let people find you by name?</h1>
    <p>This is optional. People who know you can look you up by your real name and send you one message, without saying who they are. They never see your username, and people nearby don't see your name unless you tell them.</p>
    <NameForm profile={{ state: "none" }} findable label="Let people find me" onMe={onMe} />
    <button type="button" className="quiet" onClick={onSkip}>Skip for now</button>
    <p className="hint">You can add your name or turn this off later, under You.</p>
  </Page>
);
