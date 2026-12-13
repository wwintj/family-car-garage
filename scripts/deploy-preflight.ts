import "dotenv/config";

import { spawnSync } from "node:child_process";
import {
  accessSync,
  constants,
  readdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import path from "node:path";

import { getServerEnv } from "../src/lib/env";
import { getMasterKeyStatus } from "../src/server/ai/ai-crypto";
import { getPrismaClient } from "../src/server/db/prisma";
import { isNotifyKeyAvailable } from "../src/server/notify/notify-crypto";
import { readVapidKeys } from "../src/server/notify/web-push";
import {
  evaluatePreflight,
  grantFlags,
  type DirectoryFact,
  type PreflightFacts,
} from "../src/server/ops/preflight-core";

/**
 * Usage: pnpm deploy:preflight   (read-only; run on the server before a deploy)
 * Prints PASS / WARN / FAIL lines without any secret. Exit codes: 0 no
 * failures, 1 at least one FAIL.
 */
function writable(target: string): boolean {
  try {
    accessSync(target, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

function directoryFact(name: string, value: string | undefined): DirectoryFact {
  const resolved = value ? path.resolve(value) : "";
  let exists = false;
  let openToOthers = false;
  try {
    const info = statSync(resolved);
    exists = info.isDirectory();
    openToOthers = (info.mode & 0o007) !== 0;
  } catch {
    exists = false;
  }
  const publicDir = path.resolve("public");
  return {
    name,
    exists,
    writable: exists && writable(resolved),
    openToOthers,
    insidePublic:
      resolved === publicDir || resolved.startsWith(`${publicDir}${path.sep}`),
  };
}

function rsaKeyReadable(file: string | undefined): boolean {
  if (!file) return false;
  try {
    return readFileSync(file, "utf8").includes("-----BEGIN PUBLIC KEY-----");
  } catch {
    return false;
  }
}

function mysqldumpVersion(): string | null {
  const result = spawnSync(
    process.env.MYSQLDUMP_BIN || "mysqldump",
    ["--version"],
    {
      encoding: "utf8",
    },
  );
  return result.status === 0 ? result.stdout.trim().slice(0, 120) : null;
}

async function databaseFacts(): Promise<PreflightFacts["database"]> {
  try {
    const prisma = getPrismaClient();
    const [variables] = await prisma.$queryRaw<
      Array<{
        version: string;
        logBin: number | bigint;
        trust: number | bigint;
      }>
    >`SELECT VERSION() AS version, @@log_bin AS logBin, @@log_bin_trust_function_creators AS trust`;
    const grants = await prisma.$queryRaw<
      Array<Record<string, string>>
    >`SHOW GRANTS`;
    const flags = grantFlags(grants.map((row) => Object.values(row)[0] ?? ""));
    let applied: string[] = [];
    let failed = 0;
    try {
      const rows = await prisma.$queryRaw<
        Array<{ name: string; finished: Date | null; rolledBack: Date | null }>
      >`SELECT migration_name AS name, finished_at AS finished, rolled_back_at AS rolledBack FROM _prisma_migrations`;
      applied = rows
        .filter((row) => row.finished && !row.rolledBack)
        .map((row) => row.name)
        .sort();
      failed = rows.filter((row) => !row.finished && !row.rolledBack).length;
    } catch {
      applied = [];
    }
    return {
      connected: true,
      version: String(variables?.version ?? "unknown"),
      logBin: Number(variables?.logBin ?? 0) === 1,
      trustFunctionCreators: Number(variables?.trust ?? 0) === 1,
      hasSuper: flags.hasSuper,
      hasTrigger: flags.hasTrigger,
      applied,
      failed,
    };
  } catch (error) {
    const code =
      error instanceof Error && "code" in error ? String(error.code) : "";
    return {
      connected: false,
      error: `cannot connect or query${code ? ` (${code})` : ""}`,
    };
  }
}

async function main() {
  let envError: string | null = null;
  let production = false;
  let dirs: Record<string, string | undefined> = {};
  try {
    const env = getServerEnv();
    production = env.NODE_ENV === "production";
    dirs = {
      PRIVATE_UPLOAD_DIR: env.PRIVATE_UPLOAD_DIR,
      TEMP_UPLOAD_DIR: env.TEMP_UPLOAD_DIR,
      LOG_DIR: env.LOG_DIR,
    };
  } catch (error) {
    // The message names variables and rules, never their values.
    envError = error instanceof Error ? error.message : "invalid environment";
  }

  const backupDir = process.env.BACKUP_DIR?.trim();
  const facts: PreflightFacts = {
    envError,
    production,
    keys: {
      ai: getMasterKeyStatus(process.env).status,
      notify: isNotifyKeyAvailable(process.env),
      vapid: readVapidKeys(process.env) !== null,
    },
    directories: Object.entries(dirs).map(([name, value]) =>
      directoryFact(name, value),
    ),
    backupDir: {
      set: Boolean(backupDir),
      writable: Boolean(backupDir) && writable(path.resolve(backupDir!)),
    },
    database: envError
      ? { connected: false, error: "skipped: environment is invalid" }
      : await databaseFacts(),
    localMigrations: readdirSync("prisma/migrations", { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && /^\d/.test(entry.name))
      .map((entry) => entry.name)
      .sort(),
    dbAuth: {
      rsaKeyPath: Boolean(process.env.DB_RSA_PUBLIC_KEY_PATH?.trim()),
      rsaKeyReadable: rsaKeyReadable(
        process.env.DB_RSA_PUBLIC_KEY_PATH?.trim(),
      ),
      retrieval: process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === "true",
    },
    mysqldump: mysqldumpVersion(),
  };

  const results = evaluatePreflight(facts);
  for (const result of results) {
    console.log(`${result.level} ${result.code} ${result.message}`);
  }
  const failures = results.filter((result) => result.level === "FAIL").length;
  const warnings = results.filter((result) => result.level === "WARN").length;
  console.log(`SUMMARY ${failures} fail, ${warnings} warn`);
  process.exitCode = failures > 0 ? 1 : 0;
  if (!envError) await getPrismaClient().$disconnect();
}

main().catch(() => {
  console.error("FAIL PREFLIGHT unexpected error");
  process.exitCode = 1;
});
