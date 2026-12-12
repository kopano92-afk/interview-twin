import { idToken } from "./firebase";

/**
 * By default the browser calls /api on its own origin and Vite proxies it to the server, which
 * is what makes the iPhone (HTTPS on the LAN) work. VITE_API_BASE_URL is only used when it is
 * reachable from this page: not a localhost URL seen from another device, and not http from https.
 */
function apiBase(): string {
  const configured = (import.meta.env.VITE_API_BASE_URL ?? "").trim().replace(/\/+$/, "");
  if (!configured) return "";
  const pointsAtLocalhost = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(configured);
  const pageIsLocal = ["localhost", "127.0.0.1"].includes(location.hostname);
  if (pointsAtLocalhost && !pageIsLocal) return "";
  if (location.protocol === "https:" && configured.startsWith("http:")) return "";
  return configured;
}

const BASE = apiBase();

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, opts: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const token = await idToken();
  let res: Response;
  try {
    res = await fetch(`${BASE}/api${path}`, {
      method: opts.method ?? (opts.body === undefined ? "GET" : "POST"),
      headers: {
        Authorization: `Bearer ${token}`,
        ...(opts.body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: opts.signal,
    });
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    throw new ApiError("Can't reach the Interview Twin server. Is it running?", 0);
  }
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new ApiError(data.error ?? `Request failed (${res.status}).`, res.status);
  return data as T;
}
