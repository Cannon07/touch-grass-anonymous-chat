const production = process.env.NODE_ENV === "production";

function required(name: string, localDefault: string): string {
  const value = process.env[name];
  if (value) return value;
  if (production) throw new Error(`${name} must be set in production`);
  return localDefault;
}

export const config = {
  production,
  port: Number(process.env.PORT ?? 5191),
  databaseUrl: required("DATABASE_URL", "postgres://touchgrass:local-only@127.0.0.1:5440/touchgrass"),
  /** Keys the hashes of phone numbers and login codes, so a leaked database can't be reversed by guessing. */
  hashSecret: required("HASH_SECRET", "local-only-secret"),
  webOrigin: required("WEB_ORIGIN", "http://localhost:5190"),
  /** Fake users and shortcuts. Refuses to turn on in production. */
  devTools: !production && process.env.DEV_TOOLS === "1",
};

/** Product rules from docs/spec.md. All of these are starting guesses to tune with real usage. */
export const rules = {
  crowdMinimum: 20,
  maxRings: 11,
  ringKm: 0.92,
  listMaximum: 200,
  activeMinutes: 30,
  statusHours: 4,
  usernameChangeHours: 24,
  reappearMinutes: { min: 2, max: 10 },
  openingsPerDay: 20,
  searchesPerDay: 30,
  searchRequestsPerDay: 5,
  searchResults: 10,
  /** Distance is compared on a much coarser grid than the list: cells about 6 km across. */
  distanceResolution: 6,
  distanceRings: { nearby: 1, area: 4 },
  movesPerHour: 30,
  sessionDays: 30,
  codeMinutes: 10,
  codeAttempts: 5,
  codesPerHour: 5,
  codesPerHourPerIp: 20,
};
