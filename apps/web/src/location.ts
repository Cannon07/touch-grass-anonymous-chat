import { api } from "./api";

/**
 * Silently detects the user's city using IP geolocation without prompting for GPS.
 * Tries the server first, then client-side IP lookup if a reverse proxy masks the client IP.
 */
export async function detectCitySilently(): Promise<string | null> {
  try {
    const server = await api.detectCity();
    if (server.city?.trim()) return server.city.trim();
  } catch {
    // Fall through to client-side IP lookup.
  }

  for (const lookup of [
    async () => {
      const res = await fetch("https://ipwho.is/", { signal: AbortSignal.timeout(4_000) });
      if (!res.ok) return null;
      const data = (await res.json()) as { success?: boolean; city?: string };
      return data.success === false ? null : data.city?.trim() || null;
    },
    async () => {
      const res = await fetch("https://freeipapi.com/api/json", { signal: AbortSignal.timeout(4_000) });
      if (!res.ok) return null;
      const data = (await res.json()) as { cityName?: string };
      const city = data.cityName?.trim();
      return city && city !== "-" ? city : null;
    },
  ]) {
    try {
      const city = await lookup();
      if (city) return city;
    } catch {
      // Ignore network/timeout failures — background detection is best-effort.
    }
  }

  return null;
}
