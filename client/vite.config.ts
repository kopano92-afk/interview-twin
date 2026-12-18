import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import mkcert from "vite-plugin-mkcert";

/**
 * Firebase App Hosting hands the build a FIREBASE_WEBAPP_CONFIG JSON with the web app's public
 * config. Any VITE_FIREBASE_* value not set in .env or the host's settings is filled from it,
 * so the hosted build needs no Firebase web values typed in by hand.
 */
function fillFirebaseWebConfig(fileEnv: Record<string, string>) {
  const raw = process.env.FIREBASE_WEBAPP_CONFIG;
  if (!raw) return;
  let cfg: Record<string, unknown>;
  try {
    cfg = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    console.warn("[vite] FIREBASE_WEBAPP_CONFIG is not valid JSON; using VITE_FIREBASE_* values only.");
    return;
  }
  const pairs: [string, string][] = [
    ["VITE_FIREBASE_API_KEY", "apiKey"],
    ["VITE_FIREBASE_AUTH_DOMAIN", "authDomain"],
    ["VITE_FIREBASE_PROJECT_ID", "projectId"],
    ["VITE_FIREBASE_APP_ID", "appId"],
  ];
  for (const [envName, key] of pairs) {
    const value = cfg[key];
    if (!process.env[envName]?.trim() && !fileEnv[envName]?.trim() && typeof value === "string" && value.trim()) process.env[envName] = value.trim();
  }
}

// One .env at the repo root is shared by the server and the client.
export default defineConfig(({ mode }) => {
  fillFirebaseWebConfig(loadEnv(mode, "..", "VITE_"));
  const rootEnv = loadEnv(mode, "..", "");
  const apiPort = rootEnv.PORT || "8787";
  const https = process.env.INTERVIEW_TWIN_HTTPS === "1";
  return {
    envDir: "..",
    plugins: [react(), ...(https ? [mkcert({ savePath: ".mkcert" })] : [])],
    server: {
      host: https ? true : "localhost",
      port: 5173,
      strictPort: true,
      // The browser calls /api on its own origin, and Vite forwards it to the Express server.
      // This keeps the phone on one HTTPS origin (no mixed content, no extra certificate).
      proxy: {
        "/api": { target: `http://localhost:${apiPort}`, changeOrigin: false },
      },
    },
    build: { target: "es2020", sourcemap: false, chunkSizeWarningLimit: 1500 },
  };
});
