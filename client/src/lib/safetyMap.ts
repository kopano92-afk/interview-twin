import L from "./leafletGlobal";
import "leaflet.heat";
import "leaflet/dist/leaflet.css";
import type { PinnedReport } from "../types";

const CATEGORY_LABEL: Record<PinnedReport["category"], string> = {
  kidnapping: "Kidnapping",
  human_trafficking: "Human trafficking",
  fake_job_trap: "Fake job trap",
  hijacking: "Hijacking",
  robbery: "Robbery",
  assault: "Assault",
  murder: "Murder",
  other: "Incident",
};

export const categoryLabel = (c: PinnedReport["category"]) => CATEGORY_LABEL[c];

export const FENCES = [500, 2000] as const;

/** Counts sourced, pinned reports inside each geofence. */
export function fenceCounts(reports: PinnedReport[]) {
  return FENCES.map((r) => reports.filter((x) => x.metres <= r).length);
}

/** Popup built from DOM nodes, never from HTML strings, because the text comes from the web. */
function popup(r: PinnedReport): HTMLElement {
  const box = document.createElement("div");
  box.className = "map-pop";
  const h = document.createElement("strong");
  h.textContent = `${CATEGORY_LABEL[r.category]} · ${r.date || "date not given"}`;
  const p = document.createElement("p");
  p.textContent = r.what;
  const d = document.createElement("p");
  d.className = "map-pop-meta";
  d.textContent = `${r.metres < 1000 ? `${r.metres} m` : `${(r.metres / 1000).toFixed(1)} km`} from the job address`;
  box.append(h, p, d);
  try {
    const u = new URL(r.source.uri);
    if (u.protocol === "https:") {
      const a = document.createElement("a");
      a.href = u.href;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = r.source.title || "Source";
      box.append(a);
    }
  } catch {
    /* no link */
  }
  return box;
}

export function drawSafetyMap(
  el: HTMLElement,
  job: { lat: number; lng: number; label: string; precise: boolean },
  reports: PinnedReport[],
  osmGeocoder: boolean,
): () => void {
  const map = L.map(el, { zoomControl: true, attributionControl: true, scrollWheelZoom: false, tap: true } as L.MapOptions);
  L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
    maxZoom: 19,
    attribution: "Imagery © Esri, Maxar, Earthstar Geographics, and the GIS User Community",
  }).addTo(map);
  // Street and place names on top of the imagery, so people can find their way.
  L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}", {
    maxZoom: 19,
    opacity: 0.9,
  }).addTo(map);
  if (osmGeocoder) map.attributionControl.addAttribution("Search © OpenStreetMap contributors");

  const counts = fenceCounts(reports);
  const fenceColour = (i: number) => (counts[i]! === 0 ? "#34d399" : i === 0 ? "#fb7185" : "#ffb020");
  const fences = FENCES.map((radius, i) =>
    L.circle([job.lat, job.lng], {
      radius,
      color: fenceColour(i),
      weight: 2,
      dashArray: i === 1 ? "6 6" : undefined,
      fillColor: fenceColour(i),
      fillOpacity: counts[i]! > 0 ? 0.08 : 0.03,
      interactive: false,
    }).addTo(map),
  );

  if (reports.length > 0) {
    const heat = (L as unknown as { heatLayer: (pts: [number, number, number][], o: object) => L.Layer }).heatLayer(
      reports.map((r) => [r.lat, r.lng, r.weight / 3]),
      { radius: 35, blur: 25, maxZoom: 17, minOpacity: 0.35, gradient: { 0.3: "#ffb020", 0.65: "#fb7185", 1: "#e11d48" } },
    );
    heat.addTo(map);
    for (const r of reports) {
      L.circleMarker([r.lat, r.lng], {
        radius: 9 + r.severity * 2,
        color: "#fff",
        weight: 2,
        fillColor: r.severity >= 3 ? "#e11d48" : r.severity === 2 ? "#fb7185" : "#ffb020",
        fillOpacity: 0.95,
      })
        .bindPopup(popup(r), { maxWidth: 260 })
        .addTo(map);
    }
  }

  const jobMarker = L.circleMarker([job.lat, job.lng], { radius: 10, color: "#0b0b10", weight: 3, fillColor: "#60a5fa", fillOpacity: 1 })
    .bindTooltip("Job location", { permanent: false, direction: "top" })
    .addTo(map);

  const group = L.featureGroup([...fences, jobMarker]);
  map.fitBounds(group.getBounds(), { padding: [16, 16] });
  if (!job.precise) map.setZoom(Math.min(map.getZoom(), 14));
  // Safari sometimes measures the container before layout settles.
  const t = setTimeout(() => map.invalidateSize(), 250);
  return () => {
    clearTimeout(t);
    map.remove();
  };
}
