import { useId, useMemo, type ReactNode } from "react";

/**
 * Identity is the interface: anonymous is cool, frosted and out of focus;
 * revealed is warm and sharp. An anonymous avatar is worked out from the
 * username alone, so both people see the same one and it says nothing
 * about who is behind it.
 */

function seeded(text: string): () => number {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

/* Cool, desaturated slate tones only — warmth is reserved for reveal. */
const tones = ["#7d8ea3", "#64748b", "#8fa3b8", "#5b7186", "#93a5b5", "#6e8299"];

export function AnonymousAvatar({ name, size = 44 }: { name: string; size?: number }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const blobs = useMemo(() => {
    const rand = seeded(name);
    return Array.from({ length: 4 }, () => ({
      cx: 12 + rand() * 24,
      cy: 12 + rand() * 24,
      r: 9 + rand() * 11,
      fill: tones[Math.floor(rand() * tones.length)]!,
      opacity: 0.35 + rand() * 0.4,
    }));
  }, [name]);
  return (
    <svg
      className="anon-avatar"
      width={size}
      height={size}
      viewBox="0 0 48 48"
      role="img"
      aria-label={`Anonymous, ${name}`}
      style={{ width: size, height: size }}
    >
      <defs>
        <clipPath id={`clip-${uid}`}><circle cx="24" cy="24" r="24" /></clipPath>
        <filter id={`frost-${uid}`} x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
      </defs>
      <g clipPath={`url(#clip-${uid})`}>
        <rect width="48" height="48" className="anon-bg" />
        <g filter={`url(#frost-${uid})`}>
          {blobs.map((b, i) => (
            <circle key={i} cx={b.cx} cy={b.cy} r={b.r} fill={b.fill} opacity={b.opacity} />
          ))}
        </g>
        <circle cx="24" cy="24" r="23.25" className="anon-ring" fill="none" />
      </g>
    </svg>
  );
}

/**
 * The mark — an aperture resolving left to right: the left half is frosted
 * (halftone dots in cool slate, so it still reads as texture at 16px where a
 * blur filter would vanish), the right half is clear, and one sharp amber
 * point sits in focus. Same geometry as public/icon.svg.
 */
export function LogoMark({ size = 32 }: { size?: number }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const dots: Array<[number, number]> = [];
  for (let x = 9; x <= 21; x += 4) for (let y = 9; y <= 39; y += 4) {
    if ((x - 24) ** 2 + (y - 24) ** 2 < 19 ** 2) dots.push([x + ((y / 4) % 2) * 2, y]);
  }
  return (
    <svg className="logo-mark" width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <defs>
        <clipPath id={`logo-clip-${uid}`}><circle cx="24" cy="24" r="20" /></clipPath>
      </defs>
      <g clipPath={`url(#logo-clip-${uid})`}>
        <rect x="4" y="4" width="20" height="40" className="logo-frost" />
        {dots.map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.15" className="logo-grain" />)}
      </g>
      <circle cx="24" cy="24" r="20" className="logo-ring" fill="none" />
      <line x1="24" y1="4" x2="24" y2="44" className="logo-ring" strokeWidth="1.5" />
      <circle cx="33" cy="24" r="5" className="logo-dot" />
    </svg>
  );
}

export function Wordmark({ size = 36 }: { size?: number }) {
  return (
    <span className="wordmark">
      <LogoMark size={size} />
      <span>Touch Grass</span>
    </span>
  );
}

const iconProps = {
  width: 21,
  height: 21,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.5,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
} as const;

export const CompassIcon = () => (
  <svg {...iconProps}><circle cx="12" cy="12" r="9" /><path d="m15.5 8.5-2 5-5 2 2-5z" /></svg>
);
export const SearchIcon = () => (
  <svg {...iconProps}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.8-3.8" /></svg>
);
export const ChatIcon = () => (
  <svg {...iconProps}><path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.5L3 21l2-5.6A8.5 8.5 0 1 1 21 11.5Z" /></svg>
);
export const UserIcon = () => (
  <svg {...iconProps}><circle cx="12" cy="8" r="4" /><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" /></svg>
);
export const EyeIcon = () => (
  <svg {...iconProps} width={17} height={17}><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="3" /></svg>
);
export const EyeOffIcon = () => (
  <svg {...iconProps} width={17} height={17}><path d="M4 4l16 16" /><path d="M10.6 6.2A9.6 9.6 0 0 1 12 6c6 0 9.5 6 9.5 6a17 17 0 0 1-3.3 3.7M6.6 7.4A16.4 16.4 0 0 0 2.5 12S6 18 12 18c1.5 0 2.8-.3 4-.9" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /></svg>
);

export const MoreIcon = () => (
  <svg {...iconProps}><circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" /><circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none" /></svg>
);
export const BackIcon = () => (
  <svg {...iconProps}><path d="m14.5 5.5-6 6.5 6 6.5" /></svg>
);
export const SendIcon = () => (
  <svg {...iconProps}><path d="M12 19V5" /><path d="m5.5 11.5 6.5-6.5 6.5 6.5" /></svg>
);
export const ShieldIcon = () => (
  <svg {...iconProps} width={17} height={17}><path d="M12 3.5 5 6v5.5c0 4.4 2.9 7.4 7 9 4.1-1.6 7-4.6 7-9V6Z" /><path d="m9 11.8 2.2 2.2L15.5 9.5" /></svg>
);
export const CloseIcon = () => (
  <svg {...iconProps} width={18} height={18}><path d="m6 6 12 12M18 6 6 18" /></svg>
);
export const LinkIcon = () => (
  <svg {...iconProps} width={17} height={17}><path d="M10 14a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" /><path d="M14 10a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" /></svg>
);

export const MenuIcon = () => (
  <svg {...iconProps}><path d="M4 7h16M4 12h16M4 17h16" /></svg>
);
export const LogoutIcon = () => (
  <svg {...iconProps}><path d="M14 5H7a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h7" /><path d="m11 15 3-3-3-3" /><path d="M14 12H4" /></svg>
);

export const GearIcon = () => (
  <svg {...iconProps}><circle cx="12" cy="12" r="3.2" /><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1" /></svg>
);
export const MoonIcon = () => (
  <svg {...iconProps}><path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5Z" /></svg>
);
export const ChevronIcon = () => (
  <svg {...iconProps} width={17} height={17}><path d="m9.5 5.5 6 6.5-6 6.5" /></svg>
);
export const InfoIcon = () => (
  <svg {...iconProps}><circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><circle cx="12" cy="8" r="0.6" fill="currentColor" /></svg>
);

/**
 * Illustrated avatars for known people without a photo — ten flat designs,
 * assigned deterministically from the name, so a person keeps the same one
 * everywhere and new users get one automatically. No initial letters.
 */
const illustratedPalettes: Array<[string, string, string]> = [
  ["#2c2313", "#e08a3c", "#f5e6cf"], ["#232c36", "#94a7bb", "#f2f2f0"],
  ["#2a2135", "#b39ddb", "#f3eafd"], ["#17302b", "#5fb8a6", "#e2f4ef"],
  ["#1d2b3a", "#6fa8c9", "#e6f2fa"], ["#26221a", "#f0c75e", "#fff6dd"],
  ["#331c18", "#e5735f", "#fdeae6"], ["#2e2419", "#c99a63", "#f7ead9"],
  ["#1e3320", "#8fbf6f", "#edf7e4"], ["#2f1e2e", "#d98bb8", "#fbeef6"],
];

function illustration(kind: number, main: string, cream: string) {
  const eye = "#17181c";
  switch (kind) {
    case 0: return (<> {/* fox */}
      <path d="M13 10 22 20 11 24Z" fill={main} /><path d="M35 10 26 20 37 24Z" fill={main} />
      <path d="M11 21Q24 13 37 21Q36 35 24 42Q12 35 11 21Z" fill={main} />
      <path d="M17 32Q24 28 31 32Q28 39 24 42Q20 39 17 32Z" fill={cream} />
      <circle cx="18" cy="26" r="1.8" fill={eye} /><circle cx="30" cy="26" r="1.8" fill={eye} />
      <circle cx="24" cy="35" r="1.9" fill={eye} /></>);
    case 1: return (<> {/* owl */}
      <ellipse cx="24" cy="27" rx="13" ry="15" fill={main} />
      <circle cx="18.5" cy="23" r="5.2" fill={cream} /><circle cx="29.5" cy="23" r="5.2" fill={cream} />
      <circle cx="18.5" cy="23" r="2.2" fill={eye} /><circle cx="29.5" cy="23" r="2.2" fill={eye} />
      <path d="M21.5 29h5L24 33Z" fill="#f0a832" />
      <path d="M17 38q7 4 14 0" stroke={cream} strokeWidth="2" fill="none" strokeLinecap="round" /></>);
    case 2: return (<> {/* cat */}
      <path d="M13 20 15 9l8 7Z" fill={main} /><path d="M35 20 33 9l-8 7Z" fill={main} />
      <circle cx="24" cy="28" r="13.5" fill={main} />
      <circle cx="18.5" cy="27" r="1.9" fill={eye} /><circle cx="29.5" cy="27" r="1.9" fill={eye} />
      <path d="M22.8 32h2.4L24 34Z" fill={eye} />
      <path d="M8 31h7M9 36l6-2M40 31h-7M39 36l-6-2" stroke={cream} strokeWidth="1.6" strokeLinecap="round" /></>);
    case 3: return (<> {/* bird */}
      <ellipse cx="23" cy="29" rx="12" ry="11" fill={main} />
      <circle cx="31" cy="19" r="7.5" fill={main} />
      <path d="M37 18l7 2.5-7 3Z" fill="#f0a832" />
      <circle cx="32.5" cy="17.5" r="1.7" fill={eye} />
      <path d="M15 27q8-6 13 1-6 7-13 3Z" fill={cream} opacity="0.85" />
      <path d="M12 34l-5 5M16 37l-3 6" stroke={main} strokeWidth="3" strokeLinecap="round" /></>);
    case 4: return (<> {/* whale */}
      <path d="M8 30q2-12 18-12 13 0 15 9l6-6q1 10-6 14-5 7-17 7Q10 42 8 30Z" fill={main} />
      <path d="M12 36q12 6 26-1-4 6-14 6-9 0-12-5Z" fill={cream} opacity="0.9" />
      <circle cx="17" cy="29" r="1.9" fill={eye} />
      <circle cx="22" cy="11" r="1.8" fill={cream} /><circle cx="27" cy="8" r="1.4" fill={cream} /><circle cx="17" cy="8" r="1.3" fill={cream} /></>);
    case 5: return (<> {/* moon */}
      <path d="M33 7a18 18 0 1 0 8 26A14.5 14.5 0 0 1 33 7Z" fill={main} />
      <path d="M36 10l1.6 4.2L42 16l-4.4 1.8L36 22l-1.6-4.2L30 16l4.4-1.8Z" fill={cream} />
      <circle cx="38" cy="31" r="1.7" fill={cream} /></>);
    case 6: return (<> {/* comet */}
      <path d="M28 28 8 42M31 23 13 31M24 33l-9 12" stroke={main} strokeWidth="3.4" strokeLinecap="round" opacity="0.75" />
      <circle cx="33" cy="16" r="10" fill={main} />
      <circle cx="30" cy="13" r="3" fill={cream} opacity="0.85" />
      <circle cx="38" cy="21" r="1.8" fill={eye} opacity="0.35" /></>);
    case 7: return (<> {/* bear */}
      <circle cx="14" cy="15" r="6" fill={main} /><circle cx="34" cy="15" r="6" fill={main} />
      <circle cx="14" cy="15" r="2.8" fill={cream} /><circle cx="34" cy="15" r="2.8" fill={cream} />
      <circle cx="24" cy="29" r="14" fill={main} />
      <ellipse cx="24" cy="34" rx="6.5" ry="5" fill={cream} />
      <circle cx="18" cy="26" r="1.9" fill={eye} /><circle cx="30" cy="26" r="1.9" fill={eye} />
      <ellipse cx="24" cy="32.5" rx="2.4" ry="1.7" fill={eye} /></>);
    case 8: return (<> {/* frog */}
      <circle cx="15" cy="16" r="6" fill={main} /><circle cx="33" cy="16" r="6" fill={main} />
      <circle cx="15" cy="16" r="3.4" fill={cream} /><circle cx="33" cy="16" r="3.4" fill={cream} />
      <circle cx="15" cy="16" r="1.7" fill={eye} /><circle cx="33" cy="16" r="1.7" fill={eye} />
      <ellipse cx="24" cy="31" rx="15" ry="12" fill={main} />
      <path d="M16 33q8 6 16 0" stroke={eye} strokeWidth="2" fill="none" strokeLinecap="round" />
      <circle cx="13" cy="31" r="2.4" fill="#e5735f" opacity="0.65" /><circle cx="35" cy="31" r="2.4" fill="#e5735f" opacity="0.65" /></>);
    default: return (<> {/* moth */}
      <ellipse cx="15" cy="20" rx="10" ry="7" fill={main} transform="rotate(-32 15 20)" />
      <ellipse cx="33" cy="20" rx="10" ry="7" fill={main} transform="rotate(32 33 20)" />
      <ellipse cx="16" cy="33" rx="8" ry="5.5" fill={main} opacity="0.75" transform="rotate(28 16 33)" />
      <ellipse cx="32" cy="33" rx="8" ry="5.5" fill={main} opacity="0.75" transform="rotate(-28 32 33)" />
      <ellipse cx="24" cy="27" rx="3.2" ry="11" fill={cream} />
      <path d="M22 17q-5-7-10-8M26 17q5-7 10-8" stroke={cream} strokeWidth="1.8" fill="none" strokeLinecap="round" /></>);
  }
}

export function IllustratedAvatar({ name, size = 44 }: { name: string; size?: number }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const kind = useMemo(() => {
    const rand = seeded(name.toLowerCase());
    return Math.floor(rand() * 10);
  }, [name]);
  const [bg, main, cream] = illustratedPalettes[kind]!;
  return (
    <svg className="face revealed illustrated" width={size} height={size} viewBox="0 0 48 48"
      role="img" aria-label={name} style={{ width: size, height: size }}>
      <defs><clipPath id={`ill-${uid}`}><circle cx="24" cy="24" r="24" /></clipPath></defs>
      <g clipPath={`url(#ill-${uid})`}>
        <rect width="48" height="48" fill={bg} />
        {illustration(kind, main, cream)}
      </g>
    </svg>
  );
}

export const PencilIcon = ({ size = 18 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" /><path d="m15 5 4 4" />
  </svg>
);

const menuIcon = (paths: ReactNode) => ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths}</svg>
);
export const FlagIcon = menuIcon(<><path d="M5 21V4" /><path d="M5 4h13l-2.5 4L18 12H5" /></>);
export const BanIcon = menuIcon(<><circle cx="12" cy="12" r="9" /><path d="m5.5 5.5 13 13" /></>);
export const TrashIcon = menuIcon(<><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /><path d="M10 11v6M14 11v6" /></>);
export const BellIcon = menuIcon(<><path d="M6 9a6 6 0 0 1 12 0c0 5 2 6 2 6H4s2-1 2-6" /><path d="M10 20a2.2 2.2 0 0 0 4 0" /></>);
export const BellOffIcon = menuIcon(<><path d="M6 9a6 6 0 0 1 10.5-4M18 9c0 5 2 6 2 6H9" /><path d="M10 20a2.2 2.2 0 0 0 4 0" /><path d="m3 3 18 18" /></>);
export const EraserIcon = menuIcon(<><path d="m7 21-4.3-4.3a2.4 2.4 0 0 1 0-3.4L12 4l8 8-6.3 6.3" /><path d="M7 21h13" /><path d="m9 11 6 6" /></>);
export const GlobeIcon = menuIcon(<><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18" /></>);
export const TypeIcon = menuIcon(<><path d="M5 6V4h14v2M12 4v16M9 20h6" /></>);
export const SparklesIcon = menuIcon(<><path d="M12 3l1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7Z" /><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8Z" /></>);
export const DatabaseIcon = menuIcon(<><ellipse cx="12" cy="5.5" rx="8" ry="3" /><path d="M4 5.5v13c0 1.7 3.6 3 8 3s8-1.3 8-3v-13" /><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" /></>);
