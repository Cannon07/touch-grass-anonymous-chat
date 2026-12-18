import { config } from "./config.ts";

/** Sends a WhatsApp text message through Evolution Go without storing or exposing secrets. */
export async function sendEvolutionText(phone: string, text: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!config.evolutionUrl || !config.evolutionKey) {
    return { ok: false, reason: "Evolution API URL/key is not configured on the server." };
  }
  try {
    const res = await fetch(`${config.evolutionUrl}/send/text`, {
      method: "POST",
      headers: { apikey: config.evolutionKey, "content-type": "application/json" },
      body: JSON.stringify({ number: phone.replace(/^\+/, ""), text }),
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) return { ok: false, reason: `Evolution responded with HTTP ${res.status}.` };
    return { ok: true };
  } catch {
    return { ok: false, reason: "Could not reach Evolution API." };
  }
}
