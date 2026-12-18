const production = process.env.NODE_ENV === "production";
const devTools = (!production && process.env.DEV_TOOLS !== "0") || process.env.DEV_TOOLS === "1";

function required(name: string, localDefault: string): string {
  const value = process.env[name];
  if (value) return value;
  if (production && !devTools) throw new Error(`${name} must be set in production`);
  return localDefault;
}

export const config = {
  production,
  port: Number(process.env.PORT ?? 5191),
  databaseUrl: required("DATABASE_URL", "postgres://touchgrass:local-only@127.0.0.1:5440/touchgrass"),
  /** Keys the hashes of phone numbers and login codes, so a leaked database can't be reversed by guessing. */
  hashSecret: required("HASH_SECRET", "local-only-secret"),
  webOrigin: process.env.WEB_ORIGIN ?? (production ? "" : "http://localhost:5190"),
  /** Fake users and shortcuts. Enabled in dev, or when DEV_TOOLS=1. */
  devTools,
  /**
   * Signs people in with just a phone number, so testing doesn't need codes. Anyone who can reach
   * the server can then sign in as anyone, so this can't be turned on in production.
   */
  skipLoginCode: !production && process.env.SKIP_LOGIN_CODE === "1",
  evolutionUrl: (process.env.EVOLUTION_API_URL ?? "").replace(/\/+$/, ""),
  evolutionKey: process.env.EVOLUTION_API_KEY ?? "",
  publicWebUrl: (process.env.PUBLIC_WEB_URL || process.env.WEB_ORIGIN || "https://touch-grass.deployinn.com").replace(/\/+$/, ""),
  adminPhones: (process.env.ADMIN_PHONES ?? "").split(",").map((s) => s.trim()).filter(Boolean),
  adminKey: process.env.ADMIN_KEY ?? "",
};

/**
 * Other people needed nearby before the list is shown. With only a few it's easy to work out who's
 * who, so a lower number is for testing only and is ignored in production.
 */
function crowdMinimum(): number {
  const agreed = 1;
  const testing = Number(process.env.CROWD_MINIMUM);
  return Number.isInteger(testing) && testing >= 1 ? testing : agreed;
}

/** Product rules from docs/spec.md. All of these are starting guesses to tune with real usage. */
export const rules = {
  crowdMinimum: crowdMinimum(),
  listMaximum: 20,
  activeMinutes: 30,
  statusHours: 4,
  usernameChangeHours: 24,
  reappearMinutes: { min: 2, max: 10 },
  openingsPerDay: 20,
  searchesPerDay: 30,
  searchRequestsPerDay: 5,
  searchResults: 10,
  movesPerHour: 30,
  sessionDays: 365,
  codeMinutes: 10,
  codeAttempts: 5,
  codesPerHour: 5,
  codesPerHourPerIp: 20,
};
