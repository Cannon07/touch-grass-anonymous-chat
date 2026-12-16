/** Detects the user's city from browser geolocation via client-side reverse geocoding, never sending exact coordinates to our server. */
export async function detectCityFromBrowser(): Promise<string> {
  if (!("geolocation" in navigator)) {
    throw new Error("Location is not available in this browser.");
  }
  const coords = await new Promise<GeolocationCoordinates>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve(pos.coords),
      (err) => {
        reject(
          new Error(
            err.code === err.PERMISSION_DENIED
              ? "Location permission was denied. Type your city below instead."
              : "Couldn't get your location. Type your city below instead.",
          ),
        );
      },
      { enableHighAccuracy: false, maximumAge: 300_000, timeout: 10_000 },
    );
  });
  const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(coords.latitude)}&longitude=${encodeURIComponent(coords.longitude)}&localityLanguage=en`;
  const res = await fetch(url);
  if (!res.ok) throw new Error("Couldn't look up your city. Type your city below instead.");
  const data = (await res.json()) as { city?: string; locality?: string; principalSubdivision?: string };
  const city = (data.city || data.locality || data.principalSubdivision || "").trim();
  if (!city) throw new Error("Couldn't determine your city. Type it below instead.");
  return city;
}
