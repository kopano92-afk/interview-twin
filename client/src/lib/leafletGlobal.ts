import L from "leaflet";

// leaflet.heat is a classic plugin that attaches itself to a global L, so it must exist first.
(window as unknown as { L: typeof L }).L = L;

export default L;
