import { env } from "./env.js";

export interface GeoPoint {
  lat: number;
  lng: number;
  label: string;
  /** True when the match is a street, address or building, not just a suburb or city. */
  precise: boolean;
  provider: "google" | "osm";
}

const cache = new Map<string, { at: number; value: GeoPoint | null }>();
const CACHE_MS = 24 * 60 * 60_000;

// Nominatim allows at most 1 request per second per application, so calls are queued.
let osmQueue: Promise<unknown> = Promise.resolve();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function valid(lat: number, lng: number) {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

async function googleGeocode(query: string): Promise<GeoPoint | null> {
  const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
  url.searchParams.set("address", query);
  url.searchParams.set("region", "za");
  url.searchParams.set("key", env.GOOGLE_MAPS_API_KEY ?? "");
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Geocoding returned ${res.status}`);
  const data = (await res.json()) as {
    status: string;
    results?: { formatted_address: string; types: string[]; geometry: { location: { lat: number; lng: number }; location_type: string } }[];
  };
  if (data.status === "ZERO_RESULTS") return null;
  if (data.status !== "OK") throw new Error(`Geocoding status ${data.status}`);
  const r = data.results?.[0];
  if (!r || !valid(r.geometry.location.lat, r.geometry.location.lng)) return null;
  const preciseTypes = ["street_address", "premise", "subpremise", "establishment", "point_of_interest", "route", "intersection"];
  return {
    lat: r.geometry.location.lat,
    lng: r.geometry.location.lng,
    label: r.formatted_address.slice(0, 200),
    precise: r.types.some((t) => preciseTypes.includes(t)),
    provider: "google",
  };
}

async function osmGeocode(query: string): Promise<GeoPoint | null> {
  const run = async () => {
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.searchParams.set("q", query);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("limit", "1");
    const res = await fetch(url, {
      headers: { "User-Agent": "InterviewTwin/1.0 (job interview practice app)", "Accept-Language": "en" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Geocoding returned ${res.status}`);
    const rows = (await res.json()) as { lat: string; lon: string; display_name: string; place_rank?: number }[];
    const r = rows[0];
    if (!r) return null;
    const lat = Number(r.lat);
    const lng = Number(r.lon);
    if (!valid(lat, lng)) return null;
    // place_rank 26+ is a street, address or building in OpenStreetMap's ranking.
    return { lat, lng, label: r.display_name.slice(0, 200), precise: (r.place_rank ?? 0) >= 26, provider: "osm" as const };
  };
  const job = osmQueue.then(run, run);
  osmQueue = job.then(
    () => wait(1100),
    () => wait(1100),
  );
  return job;
}

/** Geocodes with Google when GOOGLE_MAPS_API_KEY is set, otherwise OpenStreetMap Nominatim. Results are cached for a day. */
export async function geocode(query: string): Promise<GeoPoint | null> {
  const q = query.trim().replace(/\s+/g, " ").slice(0, 200);
  if (q.length < 3) return null;
  const key = q.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  const value = env.GOOGLE_MAPS_API_KEY ? await googleGeocode(q) : await osmGeocode(q);
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 2000) cache.delete(cache.keys().next().value as string);
  return value;
}

/** Distance in metres between two points. */
export function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
