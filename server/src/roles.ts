import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { getFirestore } from "firebase-admin/firestore";
import { env, LIMITS } from "./env.js";
import "./auth.js"; // initialises firebase-admin
import type { Role } from "./types.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const ROLES_FILE = path.resolve(here, "../data/roles.json");

const roleFileSchema = z.array(
  z.object({
    id: z.string(),
    title: z.string(),
    company: z.string(),
    description: z.string(),
    questions: z.array(z.object({ text: z.string(), mustAsk: z.boolean() })),
    createdAt: z.string(),
    createdBy: z.string(),
  }),
);

/**
 * Where roles are kept. With DATA_STORE=firestore (the default, and what hosting uses) they live in
 * the Firestore "roles" collection, because a hosted server's disk is wiped whenever it restarts or
 * sleeps. With DATA_STORE=memory (local tests) they live in data/roles.json as before.
 */
const useFirestore = env.DATA_STORE === "firestore";
const rolesCollection = () => getFirestore().collection("roles");

async function loadFirestore(): Promise<Role[]> {
  const snap = await rolesCollection().orderBy("createdAt", "asc").limit(LIMITS.MAX_ROLES + 1).get();
  return roleFileSchema.parse(snap.docs.map((d) => d.data()));
}

let cache: Role[] | null = null;
let writeChain: Promise<void> = Promise.resolve();

async function load(): Promise<Role[]> {
  if (useFirestore) return loadFirestore();
  if (cache) return cache;
  try {
    const raw = await fs.readFile(ROLES_FILE, "utf8");
    cache = roleFileSchema.parse(JSON.parse(raw));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      cache = [];
    } else {
      throw new Error(`data/roles.json could not be read: ${(err as Error).message}`);
    }
  }
  return cache;
}

/** Writes atomically (temp file + rename) and serialises writes so two saves never interleave. */
function persist(roles: Role[]): Promise<void> {
  writeChain = writeChain.then(async () => {
    await fs.mkdir(path.dirname(ROLES_FILE), { recursive: true });
    const tmp = `${ROLES_FILE}.tmp-${process.pid}-${Date.now()}`;
    await fs.writeFile(tmp, JSON.stringify(roles, null, 2) + "\n", "utf8");
    await fs.rename(tmp, ROLES_FILE);
  });
  return writeChain;
}

export async function listRoles(): Promise<Role[]> {
  return [...(await load())];
}

export async function getRole(id: string): Promise<Role | undefined> {
  return (await load()).find((r) => r.id === id);
}

export async function createRole(input: Omit<Role, "id" | "createdAt">): Promise<Role> {
  const roles = await load();
  if (roles.length >= LIMITS.MAX_ROLES) throw new Error(`There is a limit of ${LIMITS.MAX_ROLES} roles. Delete one first.`);
  const role: Role = { ...input, id: randomBytes(9).toString("base64url"), createdAt: new Date().toISOString() };
  if (useFirestore) {
    await rolesCollection().doc(role.id).create(role);
    return role;
  }
  const next = [...roles, role];
  await persist(next);
  cache = next;
  return role;
}

export async function deleteRole(id: string): Promise<boolean> {
  if (useFirestore) {
    const ref = rolesCollection().doc(id);
    if (!(await ref.get()).exists) return false;
    await ref.delete();
    return true;
  }
  const roles = await load();
  const next = roles.filter((r) => r.id !== id);
  if (next.length === roles.length) return false;
  await persist(next);
  cache = next;
  return true;
}
