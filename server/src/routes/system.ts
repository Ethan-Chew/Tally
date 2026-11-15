import { execFile } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { count } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import type { FastifyInstance } from "fastify";
import { db } from "../db/client.js";
import { account_entries, account_transactions, accounts } from "../db/schema.js";
import { HttpError } from "../lib/util.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const expand = (p: string) => p.replace(/^~(?=$|\/)/, homedir());
const backupDir = () => expand(process.env.BACKUP_DIR || join(homedir(), "Documents", "maybe-lite-backups"));

function listBackups(dir: string) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => /^maybe_.*\.dump$/.test(f))
    .map((f) => { const s = statSync(join(dir, f)); return { name: f, size: s.size, modified: s.mtime.toISOString() }; })
    .sort((a, b) => b.modified.localeCompare(a.modified));
}

const rowCount = async (table: PgTable) => (await db.select({ n: count() }).from(table))[0]!.n;

/** Where the data lives, and one-click backups. Never exposes the password. */
export async function systemRoutes(app: FastifyInstance) {
  app.get("/api/system", async () => {
    let host = "unknown", port = "", name = "", user = "";
    try {
      const u = new URL(process.env.DATABASE_URL ?? "");
      host = u.hostname; port = u.port || "5432"; name = u.pathname.replace(/^\//, ""); user = decodeURIComponent(u.username);
    } catch { /* leave as unknown */ }
    const dir = backupDir();
    const backups = listBackups(dir);
    return {
      database: { host, port, name, user, local: ["localhost", "127.0.0.1", "::1"].includes(host) },
      counts: { accounts: await rowCount(accounts), transactions: await rowCount(account_transactions), entries: await rowCount(account_entries) },
      backups: { dir, mirror: process.env.BACKUP_MIRROR_DIR ? expand(process.env.BACKUP_MIRROR_DIR) : null, keep: Number(process.env.BACKUP_KEEP ?? 14), count: backups.length, latest: backups.slice(0, 5) },
    };
  });

  app.post("/api/system/backup", async () => {
    const script = join(root, "scripts/db/backup.sh");
    if (!existsSync(script)) throw new HttpError(500, "Backup script not found");
    const out = await new Promise<string>((res, rej) =>
      execFile("bash", [script], { env: process.env, timeout: 120_000 }, (err, stdout, stderr) =>
        err ? rej(new HttpError(500, (stderr || err.message).toString().split("\n").filter(Boolean).pop() ?? "Backup failed")) : res(stdout)),
    );
    const file = out.split("\n").find((l) => l.startsWith("BACKUP_FILE="))?.slice("BACKUP_FILE=".length);
    return { file, backups: listBackups(backupDir()).slice(0, 5) };
  });
}
