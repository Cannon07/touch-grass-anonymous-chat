import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  AnonymousAvatar, BanIcon, ChevronIcon, CompassIcon, EyeIcon, EyeOffIcon,
  IllustratedAvatar, LinkIcon, LogoMark, ShieldIcon, Wordmark,
} from "./Identity.tsx";
import { Dialog } from "./ui.tsx";

const ALIASES = [
  "fleetraven499", "tidalbobcat652", "kindlyhedgehog741", "feralsnail235",
  "briskplover248", "quietotter117", "amberfox203", "lunarbadger88",
];

const reducedMotion = () =>
  typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Fades/rises children in the first time they scroll into view. */
function Reveal({ children, className = "" }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || reducedMotion() || typeof IntersectionObserver === "undefined") {
      setShown(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setShown(true);
          io.disconnect();
        }
      },
      { threshold: 0.15, rootMargin: "0px 0px -8% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className={`scroll-reveal${shown ? " in" : ""} ${className}`}>
      {children}
    </div>
  );
}

/**
 * The product in one tap: an anonymous chat plays itself, then the visitor
 * presses Reveal and the frosted alias focus-pulls into a real person.
 */
function Demo() {
  const ref = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState(0); // messages played so far
  const [phase, setPhase] = useState<"idle" | "revealing" | "done">("idle");
  const [run, setRun] = useState(0);
  const started = useRef(false);

  // Auto-play the messages when the phone scrolls into view (once per run).
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reducedMotion() || typeof IntersectionObserver === "undefined") {
      setStage(4);
      return;
    }
    let timers: ReturnType<typeof setTimeout>[] = [];
    const play = () => {
      timers = [350, 1150, 2000, 2600].map((ms, i) =>
        setTimeout(() => setStage(i + 1), ms),
      );
    };
    if (run > 0) {
      play();
      return () => timers.forEach(clearTimeout);
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && !started.current) {
          started.current = true;
          play();
          io.disconnect();
        }
      },
      { threshold: 0.35 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      timers.forEach(clearTimeout);
    };
  }, [run]);

  const reveal = () => {
    if (phase !== "idle") return;
    setStage(4);
    setPhase("revealing");
    setTimeout(() => setPhase("done"), reducedMotion() ? 80 : 1150);
  };
  const replay = () => {
    setPhase("idle");
    setStage(0);
    setRun((r) => r + 1);
  };

  const known = phase !== "idle";
  return (
    <div className="demo" ref={ref}>
      <div className="demo-phone" aria-label="Demo: an anonymous chat, then a reveal">
        <div className="demo-head">
          <span className="demo-morph-stage" aria-hidden="true">
            {known ? (
              <>
                <span className="reveal-morph-ring" />
                <span className="demo-morph-anon"><AnonymousAvatar name="fleetraven499" size={38} /></span>
                <span className="demo-morph-real"><IllustratedAvatar name="Aarav Mehta" size={38} /></span>
              </>
            ) : (
              <AnonymousAvatar name="fleetraven499" size={38} />
            )}
          </span>
          <span className="demo-head-text">
            <strong className={known ? "demo-name known" : "demo-name"}>
              {phase === "done" ? "Aarav Mehta" : "fleetraven499"}
            </strong>
            <small>{phase === "done" ? "You know who they are" : "Anonymous"}</small>
          </span>
          <span className="demo-live" aria-hidden="true" />
        </div>

        <div className="demo-messages" aria-live="off">
          {stage >= 1 && (
            <p className="demo-bubble theirs">
              Hey — your talk at the meetup was the best one there. The demo at the end?
            </p>
          )}
          {stage >= 2 && <p className="demo-bubble mine">Thank you! Who is this though?</p>}
          {stage === 3 && (
            <p className="demo-bubble theirs demo-typing" aria-hidden="true">
              <span /><span /><span />
            </p>
          )}
          {stage >= 4 && (
            <p className="demo-bubble theirs">
              Someone who was too shy to say it in person. One sec…
            </p>
          )}
          {phase === "done" && (
            <p className="demo-pill">fleetraven499 is Aarav Mehta</p>
          )}
        </div>

        <div className={known ? "demo-identity known" : "demo-identity"}>
          {phase === "done" ? (
            <>
              <EyeIcon />
              <p><strong>Aarav</strong> chose to tell you. That's the whole idea.</p>
              <button type="button" className="second small" onClick={replay}>Replay</button>
            </>
          ) : (
            <>
              <EyeOffIcon />
              <p>You're anonymous as <strong>fleetraven499</strong>.</p>
              <button
                type="button"
                className={stage >= 4 ? "main small reveal-btn demo-reveal pulse" : "main small reveal-btn demo-reveal"}
                onClick={reveal}
                disabled={phase === "revealing"}
              >
                Reveal
              </button>
            </>
          )}
        </div>
      </div>
      <p className="demo-caption">
        {phase === "done" ? "You choose when they know." : "Try it — tap Reveal."}
      </p>
    </div>
  );
}

const FAQS: Array<[string, string]> = [
  ["Will they know it's me?",
   "No. When you write first, they see a one-off made-up name and a frosted avatar — not your name, photo, or number. They only learn who you are if you reveal yourself in that chat."],
  ["Do I have to reveal?",
   "Never. Revealing is always your choice, in each chat separately. Plenty of conversations can stay anonymous the whole way through."],
  ["Can I undo a reveal?",
   "No — once you've told someone who you are in a chat, that can't be taken back. That's why the app asks you to confirm first."],
  ["Is my phone number visible?",
   "Never. Your number signs you in and privately matches contacts; it is not shown to anyone, and being findable by name or number is off unless you turn it on."],
  ["What if someone harasses me?",
   "Report or block them from the chat's options. They aren't told, blocking cuts them off, and a reported chat is the only kind we open. Touch Grass is adults only, 18+."],
];

/** FAQ accordion with animated height (grid-rows trick) + rotating chevron. */
function Faq() {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className="faq">
      {FAQS.map(([q, a], i) => {
        const isOpen = open === i;
        return (
          <div key={q} className={isOpen ? "faq-item open" : "faq-item"}>
            <button
              type="button"
              className="faq-q"
              aria-expanded={isOpen}
              onClick={() => setOpen(isOpen ? null : i)}
            >
              <span>{q}</span>
              <span className="faq-chevron" aria-hidden="true"><ChevronIcon /></span>
            </button>
            <div className="faq-a" aria-hidden={!isOpen}>
              <div className="faq-a-inner"><p>{a}</p></div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** The landing page: hero with interactive demo + sign-in, then the scroll story. */
export function Landing({ children }: { children: ReactNode }) {
  const [legal, setLegal] = useState<"terms" | "privacy" | null>(null);
  const [pastHero, setPastHero] = useState(false);
  const heroRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = heroRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => setPastHero(entries.some((e) => !e.isIntersecting && e.boundingClientRect.top < 0)),
      { threshold: 0 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const toSignup = () => {
    const input = document.querySelector<HTMLInputElement>(".landing-card input");
    input?.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "center" });
    setTimeout(() => input?.focus({ preventScroll: true }), reducedMotion() ? 0 : 450);
  };

  return (
    <main className="landing">
      <header className={pastHero ? "landing-bar show" : "landing-bar"} aria-hidden={!pastHero}>
        <Wordmark size={30} />
        <button type="button" className="main small" onClick={toSignup} tabIndex={pastHero ? 0 : -1}>
          Get started
        </button>
      </header>

      <section className="landing-hero" ref={heroRef}>
        <div className="landing-copy">
          <LogoMark size={52} />
          <h1>Say it first.<br />Reveal when you're ready.</h1>
          <p className="lede">
            Message someone you know — a friend, a colleague, someone from the meetup.
            They see a made-up name. You decide if they ever learn yours.
          </p>
          <ol className="steps">
            <li><b>01</b><span><strong>Find someone</strong> — nearby, or by name</span></li>
            <li><b>02</b><span><strong>Send one message</strong> — anonymously, with consent</span></li>
            <li><b>03</b><span><strong>Reveal</strong> — only if and when you want to</span></li>
          </ol>
          <div className="alias-marquee" aria-hidden="true">
            <div className="alias-track">
              {[...ALIASES, ...ALIASES].map((alias, i) => (
                <span key={i}>{alias}</span>
              ))}
            </div>
          </div>
        </div>

        <Demo />

        <div className="landing-side">
          <div className="landing-card">
            {children}
            <p className="legal">By continuing you agree to our{" "}
              <button type="button" onClick={() => setLegal("terms")}>Terms</button> and{" "}
              <button type="button" onClick={() => setLegal("privacy")}>Privacy Policy</button>.
            </p>
          </div>
        </div>
      </section>

      <section className="landing-section">
        <Reveal>
          <p className="eyebrow">How it works</p>
          <h2>Anonymous first. In focus when you say so.</h2>
        </Reveal>
        <div className="landing-grid three">
          <Reveal className="landing-cardlet">
            <span className="cardlet-visual">
              <CompassIcon />
              <AnonymousAvatar name="quietotter117" size={40} />
              <IllustratedAvatar name="Marta Kowalska" size={40} />
            </span>
            <h3>1. Find someone</h3>
            <p>See who's nearby and up for a chat, search by name, or open a personal link someone shared with you.</p>
          </Reveal>
          <Reveal className="landing-cardlet">
            <span className="cardlet-visual">
              <AnonymousAvatar name="fleetraven499" size={44} />
              <span className="cardlet-bubble">Hey, is this seat taken?</span>
            </span>
            <h3>2. Write anonymously</h3>
            <p>You get one opening message under a made-up name. They accept before the conversation continues — no cold spam.</p>
          </Reveal>
          <Reveal className="landing-cardlet warm">
            <span className="cardlet-visual">
              <span className="cardlet-morph">
                <AnonymousAvatar name="fleetraven499" size={40} />
                <span className="reveal-arrow" aria-hidden="true">→</span>
                <IllustratedAvatar name="Aarav Mehta" size={40} />
              </span>
            </span>
            <h3>3. Reveal when ready</h3>
            <p>One tap brings you into focus — name and photo, in that chat only. Or never reveal at all. Both are fine.</p>
          </Reveal>
        </div>
      </section>

      <section className="landing-section">
        <Reveal>
          <p className="eyebrow">Two ways in</p>
          <h2>Near you, or known to you.</h2>
        </Reveal>
        <div className="landing-grid two">
          <Reveal className="landing-cardlet">
            <span className="cardlet-icon"><CompassIcon /></span>
            <h3>Nearby</h3>
            <p>People around you who've said they're up for a chat, with a status like “anyone for coffee?”. You see roughly how far — same city or not — never an exact location.</p>
          </Reveal>
          <Reveal className="landing-cardlet">
            <span className="cardlet-icon"><LinkIcon /></span>
            <h3>Your personal link</h3>
            <p>Share your link and anyone can write to you first, anonymously. Being findable by name or phone number is off by default — you turn it on only if you want it.</p>
          </Reveal>
        </div>
      </section>

      <section className="landing-section">
        <Reveal>
          <p className="eyebrow">Safety</p>
          <h2>Anonymous, but accountable.</h2>
          <p className="section-lede">
            Anonymity here is between you and the other person — not a hiding place for abuse.
          </p>
        </Reveal>
        <div className="landing-grid two">
          <Reveal className="landing-cardlet">
            <span className="cardlet-icon"><EyeOffIcon /></span>
            <h3>Your number stays yours</h3>
            <p>Your phone number is never shown to anyone. It signs you in and matches contacts privately — that's all.</p>
          </Reveal>
          <Reveal className="landing-cardlet">
            <span className="cardlet-icon"><BanIcon /></span>
            <h3>Report or block, quietly</h3>
            <p>From any chat's options. They won't be told, and blocking cuts them off completely.</p>
          </Reveal>
          <Reveal className="landing-cardlet">
            <span className="cardlet-icon"><ShieldIcon /></span>
            <h3>Adults only</h3>
            <p>Touch Grass is for people 18 or over. No threats, harassment, or sexual content involving anyone under 18 — we remove people who do this.</p>
          </Reveal>
          <Reveal className="landing-cardlet">
            <span className="cardlet-icon"><EyeIcon /></span>
            <h3>Honest about encryption</h3>
            <p>Chats aren't end-to-end encrypted. We only open one if it's reported, and an account can be traced if reported or required by law.</p>
          </Reveal>
        </div>
      </section>

      <section className="landing-section narrow">
        <Reveal>
          <p className="eyebrow">Questions</p>
          <h2>Before you ask anonymously.</h2>
        </Reveal>
        <Reveal>
          <Faq />
        </Reveal>
      </section>

      <section className="landing-cta">
        <Reveal>
          <LogoMark size={56} />
          <h2>Someone's been meaning to say something.</h2>
          <p>Maybe it's you. Say it first — reveal when you're ready.</p>
          <button type="button" className="main landing-cta-btn" onClick={toSignup}>
            Get started
          </button>
        </Reveal>
      </section>

      <footer className="landing-footer">
        <Wordmark size={30} />
        <p>Anonymous first. Reveal when ready.</p>
        <nav aria-label="Legal">
          <button type="button" onClick={() => setLegal("terms")}>Terms</button>
          <button type="button" onClick={() => setLegal("privacy")}>Privacy Policy</button>
        </nav>
      </footer>

      {legal && (
        <Dialog title={legal === "terms" ? "Terms" : "Privacy Policy"} onClose={() => setLegal(null)}>
          {legal === "terms" ? (
            <>
              <p>Touch Grass is for adults only. No threats, harassment, or sexual content involving anyone under 18 — we remove people who do this.</p>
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
