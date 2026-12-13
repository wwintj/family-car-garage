import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  mysqlDefaultsFile,
  type DatabaseTarget,
} from "@/server/ops/backup-core";

/**
 * M13: process and file helpers for the backup scripts. Credentials go to the
 * MySQL tools only through a 0600 defaults file in a private temp folder,
 * which is removed afterwards.
 */
export async function withDefaultsFile<T>(
  target: DatabaseTarget,
  run: (defaultsFile: string) => Promise<T>,
): Promise<T> {
  const folder = await mkdtemp(path.join(tmpdir(), "fcg-mysql-"));
  const file = path.join(folder, "client.cnf");
  try {
    await writeFile(file, mysqlDefaultsFile(target), { mode: 0o600 });
    return await run(file);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

export type ProcessResult = { code: number; stdout: string; stderr: string };

/** Runs a command and collects its output (for small outputs only). */
export function runCommand(
  command: string,
  args: string[],
  input?: NodeJS.ReadableStream,
): Promise<ProcessResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: [input ? "pipe" : "ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout?.setEncoding("utf8").on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr?.setEncoding("utf8").on("data", (chunk: string) => {
      stderr += chunk.slice(0, 4_000);
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
    if (input && child.stdin) {
      input.on("error", reject);
      // If the command stops reading (it failed), its exit code and stderr
      // report why; a broken pipe here would only hide that.
      child.stdin.on("error", () => undefined);
      input.pipe(child.stdin);
    }
  });
}

export async function sha256File(
  file: string,
): Promise<{ sha256: string; bytes: number }> {
  const hash = createHash("sha256");
  let bytes = 0;
  for await (const chunk of createReadStream(file)) {
    const buffer = chunk as Buffer;
    hash.update(buffer);
    bytes += buffer.length;
  }
  return { sha256: hash.digest("hex"), bytes };
}

/** One query through the mysql client; rows split on tabs. */
export async function mysqlQuery(
  mysqlBin: string,
  defaultsFile: string,
  database: string,
  sql: string,
): Promise<string[][]> {
  const result = await runCommand(mysqlBin, [
    `--defaults-extra-file=${defaultsFile}`,
    "-N",
    "-B",
    database,
    "-e",
    sql,
  ]);
  if (result.code !== 0) {
    throw new Error(`mysql failed: ${firstLine(result.stderr)}`);
  }
  return result.stdout
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => line.split("\t"));
}

export function firstLine(text: string): string {
  // MySQL error lines never contain the password; keep them short anyway.
  return (text.split("\n").find((line) => line.trim()) ?? "").slice(0, 300);
}

export type DatabaseFacts = {
  serverVersion: string;
  migrations: string[];
  tables: Record<string, number>;
  triggers: number;
};

const IDENTIFIER = /^[A-Za-z0-9_$]{1,64}$/;

export async function readDatabaseFacts(
  mysqlBin: string,
  defaultsFile: string,
  database: string,
): Promise<DatabaseFacts> {
  const [[serverVersion = ""] = []] = await mysqlQuery(
    mysqlBin,
    defaultsFile,
    database,
    "SELECT VERSION()",
  );
  const tableNames = (
    await mysqlQuery(
      mysqlBin,
      defaultsFile,
      database,
      "SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE' ORDER BY table_name",
    )
  ).map((row) => row[0]!);
  const tables: Record<string, number> = {};
  if (tableNames.length > 0) {
    for (const name of tableNames) {
      if (!IDENTIFIER.test(name)) throw new Error("Unexpected table name");
    }
    const counts = await mysqlQuery(
      mysqlBin,
      defaultsFile,
      database,
      tableNames
        .map((name) => `SELECT '${name}', COUNT(*) FROM \`${name}\``)
        .join(" UNION ALL "),
    );
    for (const [name, count] of counts) tables[name!] = Number(count);
  }
  const migrations = tableNames.includes("_prisma_migrations")
    ? (
        await mysqlQuery(
          mysqlBin,
          defaultsFile,
          database,
          "SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name",
        )
      ).map((row) => row[0]!)
    : [];
  const [[triggers = "0"] = []] = await mysqlQuery(
    mysqlBin,
    defaultsFile,
    database,
    "SELECT COUNT(*) FROM information_schema.triggers WHERE trigger_schema = DATABASE()",
  );
  return { serverVersion, migrations, tables, triggers: Number(triggers) };
}
