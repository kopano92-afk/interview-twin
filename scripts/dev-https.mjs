// Runs the API and the Vite dev server over HTTPS on your local network, so the app
// (camera + microphone) works in Safari on an iPhone on the same Wi-Fi.
import { spawn } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { networkInterfaces } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function readDotenv(file) {
  if (!existsSync(file)) return {};
  const out = {};
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "").replace(/\s+#.*$/, "");
  }
  return out;
}

function lanAddresses() {
  const ips = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family === "IPv4" && !a.internal) ips.push(a.address);
    }
  }
  // Prefer typical home/office Wi-Fi ranges first.
  return ips.sort((a, b) => Number(!/^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(a)) - Number(!/^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(b)));
}

if (!existsSync(path.join(root, ".env"))) {
  console.error("\nNo .env file at the repo root. Copy .env.example to .env and fill it in first (see README.md).\n");
  process.exit(1);
}

const fileEnv = readDotenv(path.join(root, ".env"));
const ips = lanAddresses();
const origins = new Set(
  (fileEnv.ALLOWED_ORIGIN ?? "http://localhost:5173")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
);
origins.add("https://localhost:5173");
for (const ip of ips) origins.add(`https://${ip}:5173`);

const env = { ...process.env, ALLOWED_ORIGIN: [...origins].join(","), INTERVIEW_TWIN_HTTPS: "1" };
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const children = [
  spawn(npm, ["run", "dev", "-w", "server"], { cwd: root, env, stdio: "inherit", shell: process.platform === "win32" }),
  spawn(npm, ["run", "dev", "-w", "client"], { cwd: root, env, stdio: "inherit", shell: process.platform === "win32" }),
];

setTimeout(() => {
  const line = "=".repeat(64);
  console.log(`\n${line}\n  Interview Twin over HTTPS\n`);
  console.log("  On this computer:  https://localhost:5173");
  if (ips.length === 0) console.log("  No local network address found. Is Wi-Fi connected?");
  for (const ip of ips) console.log(`  On your iPhone:    https://${ip}:5173`);
  console.log("\n  iPhone and computer must be on the same Wi-Fi.");
  console.log("  Add the iPhone address's IP to Firebase > Authentication > Settings > Authorized domains.");
  console.log(`  Safari will warn about the certificate the first time: see README "Open it on your iPhone".\n${line}\n`);
}, 4000);

const stop = () => children.forEach((c) => c.kill("SIGTERM"));
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
for (const c of children) c.on("exit", (code) => code && code !== 0 && stop());
