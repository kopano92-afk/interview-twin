import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import mkcert from "vite-plugin-mkcert";

// One .env at the repo root is shared by the server and the client.
export default defineConfig(({ mode }) => {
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
