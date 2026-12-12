import { Router, json, type NextFunction, type Request, type Response } from "express";
import { createHash, timingSafeEqual } from "node:crypto";
import { env } from "../env.js";
import { requireAuth, userOf } from "../auth.js";
import { limits } from "../limits.js";
import { adminLoginBody, createRoleBody } from "../schemas.js";
import { createRole, deleteRole, listRoles } from "../roles.js";

export const rolesRouter = Router();
const smallJson = json({ limit: "100kb" });

rolesRouter.use(requireAuth);

/** Candidates see the list of roles, but never the organisation's question text. */
rolesRouter.get("/roles", async (_req, res) => {
  const roles = await listRoles();
  res.json({
    roles: roles.map((r) => ({
      id: r.id,
      title: r.title,
      company: r.company,
      summary: r.description.slice(0, 280),
      questionCount: r.questions.length,
      mustAskCount: r.questions.filter((q) => q.mustAsk).length,
    })),
  });
});

/* ----------------------------- organisation admin ---------------------------- */

const ADMIN_GRANT_MS = 2 * 60 * 60_000;
const adminGrants = new Map<string, number>(); // Firebase uid -> expiry
const hash = (s: string) => createHash("sha256").update(s, "utf8").digest();
const passcodeHash = hash(env.ORG_ADMIN_PASSCODE);

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const until = adminGrants.get(userOf(req).uid);
  if (!until || until < Date.now()) {
    adminGrants.delete(userOf(req).uid);
    res.status(403).json({ error: "Enter the organisation passcode first." });
    return;
  }
  next();
}

rolesRouter.post("/admin/login", limits.adminLogin, smallJson, (req, res) => {
  const { passcode } = adminLoginBody.parse(req.body);
  // Compare fixed-length hashes in constant time so the passcode length and content don't leak.
  if (!timingSafeEqual(hash(passcode), passcodeHash)) {
    res.status(401).json({ error: "That passcode is not right." });
    return;
  }
  const until = Date.now() + ADMIN_GRANT_MS;
  adminGrants.set(userOf(req).uid, until);
  res.json({ ok: true, expiresAt: until });
});

rolesRouter.post("/admin/logout", (req, res) => {
  adminGrants.delete(userOf(req).uid);
  res.status(204).end();
});

rolesRouter.get("/admin/roles", limits.admin, requireAdmin, async (_req, res) => {
  res.json({ roles: await listRoles() });
});

rolesRouter.post("/admin/roles", limits.admin, requireAdmin, smallJson, async (req, res) => {
  const body = createRoleBody.parse(req.body);
  const role = await createRole({ ...body, createdBy: userOf(req).uid });
  res.status(201).json({ role });
});

rolesRouter.delete("/admin/roles/:id", limits.admin, requireAdmin, async (req, res) => {
  const id = String(req.params.id);
  if (!/^[A-Za-z0-9_-]{6,32}$/.test(id)) {
    res.status(400).json({ error: "Bad role id." });
    return;
  }
  const ok = await deleteRole(id);
  res.status(ok ? 204 : 404).end();
});

setInterval(() => {
  const now = Date.now();
  for (const [uid, until] of adminGrants) if (until < now) adminGrants.delete(uid);
}, 5 * 60_000).unref();
