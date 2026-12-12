import { useCallback, useEffect, useState } from "react";
import { latLngToCell } from "h3-js";
import { GRID_RESOLUTION } from "@touch-grass/shared";

export type Place =
  | { state: "unknown" | "asking" | "denied" | "failed" }
  | { state: "known"; cell: string };

const PRETEND = "pretend-cell";

// The only place that sees coordinates. They become a cell about 1 km across before going anywhere.
export const toCell = (lat: number, lng: number) => latLngToCell(lat, lng, GRID_RESOLUTION);

export function usePlace() {
  const [place, setPlace] = useState<Place>(() => {
    const cell = sessionStorage.getItem(PRETEND);
    return cell ? { state: "known", cell } : { state: "unknown" };
  });

  const locate = useCallback(() => {
    if (sessionStorage.getItem(PRETEND)) return;
    setPlace((p) => (p.state === "known" ? p : { state: "asking" }));
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const cell = toCell(coords.latitude, coords.longitude);
        setPlace((p) => (p.state === "known" && p.cell === cell ? p : { state: "known", cell }));
      },
      (error) => setPlace((p) =>
        error.code === error.PERMISSION_DENIED ? { state: "denied" } : p.state === "known" ? p : { state: "failed" }),
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 15_000 },
    );
  }, []);

  const pretend = useCallback((cell: string) => {
    sessionStorage.setItem(PRETEND, cell);
    setPlace({ state: "known", cell });
  }, []);

  // If permission was given before, don't make people press the button again.
  useEffect(() => {
    navigator.permissions?.query({ name: "geolocation" }).then((p) => p.state === "granted" && locate(), () => {});
  }, [locate]);

  return { place, locate, pretend };
}
