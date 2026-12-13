import "dotenv/config";

import { execFileSync, spawn } from "node:child_process";
import {
  createReadStream,
  createWriteStream,
  existsSync,
  readFileSync,
} from "node:fs";
import { chmod, mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip, createGzip } from "node:zlib";

import {
  BACKUP_FORMAT,
  backupDirName,
  backupsToPrune,
  compareRestore,
  createDumpScanner,
  describeTarget,
  isBackupManifest,
  mysqldumpArgs,
  parseMysqlUrl,
  prepareDumpLine,
  type BackupArtifact,
  type BackupManifest,
  type CheckResult,
} from "../src/server/ops/backup-core";
import {
  firstLine,
  mysqlQuery,
  readDatabaseFacts,
  runCommand,
  sha256File,
  withDefaultsFile,
} from "../src/server/ops/backup-io";

/**
 * M13 backup tool. Never prints credentials.
 *
 *   pnpm backup:create [--out <dir>] [--no-files] [--keep <n>]
 *   pnpm backup:verify <backup-dir>
 *   pnpm backup:restore <backup-dir> --target-url <mysql://...>
 *       --confirm-empty-target [--files-dir <empty dir>]
 *
 * Environment: DATABASE_URL and PRIVATE_UPLOAD_DIR (create), BACKUP_DIR
 * (default output folder), MYSQL_BIN / MYSQLDUMP_BIN (default mysql /
 * mysqldump). Exit codes: 0 ok, 1 error, 2 verification problems.
 */
const MYSQL = process.env.MYSQL_BIN || "mysql";
const MYSQLDUMP = process.env.MYSQLDUMP_BIN || "mysqldump";

function option(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  if (index === -1) return undefined;
  const value = args[index + 1];
  if (!value || value.startsWith("--")) {
    throw new Error(`${name} needs a value`);
  }
  return value;
}

function print(results: CheckResult[]) {
  for (const result of results) {
    console.log(`${result.level} ${result.code} ${result.message}`);
  }
}

async function countFiles(folder: string): Promise<number> {
  let count = 0;
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) count += await countFiles(full);
    else if (entry.isFile()) count += 1;
  }
  return count;
}

function appInfo(): BackupManifest["app"] {
  const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
    version?: string;
  };
  let commit: string | null = null;
  try {
    commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    commit = null;
  }
  return { version: pkg.version ?? "unknown", commit };
}

function lineTransform(map: (line: string) => string) {
  let rest = "";
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      const text = rest + chunk.toString("utf8");
      const lines = text.split("\n");
      rest = lines.pop() ?? "";
      callback(null, lines.map((line) => `${map(line)}\n`).join(""));
    },
    flush(callback) {
      callback(null, rest ? map(rest) : "");
    },
  });
}

async function create(args: string[]) {
  const target = parseMysqlUrl(process.env.DATABASE_URL ?? "");
  const parent = option(args, "--out") ?? process.env.BACKUP_DIR;
  if (!parent) throw new Error("Set BACKUP_DIR or pass --out <dir>");
  const includeFiles = !args.includes("--no-files");
  const keepValue = option(args, "--keep");
  const privateDir = process.env.PRIVATE_UPLOAD_DIR;
  if (includeFiles && !privateDir) {
    throw new Error("PRIVATE_UPLOAD_DIR is required (or pass --no-files)");
  }

  await mkdir(parent, { recursive: true, mode: 0o700 });
  const folder = path.join(parent, backupDirName(new Date()));
  await mkdir(folder, { mode: 0o700 });
  console.log(`backup of ${describeTarget(target)} -> ${folder}`);

  const manifest = await withDefaultsFile(target, async (defaults) => {
    const facts = await readDatabaseFacts(MYSQL, defaults, target.database);
    const sqlFile = path.join(folder, "db.sql.gz");
    const dump = spawn(
      MYSQLDUMP,
      [`--defaults-extra-file=${defaults}`, ...mysqldumpArgs(target.database)],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    let dumpError = "";
    dump.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      dumpError += chunk.slice(0, 2_000);
    });
    const exited = new Promise<number>((resolve, reject) => {
      dump.on("error", reject);
      dump.on("close", (code) => resolve(code ?? 1));
    });
    await pipeline(
      dump.stdout,
      lineTransform(prepareDumpLine),
      createGzip({ level: 6 }),
      createWriteStream(sqlFile, { mode: 0o600 }),
    );
    const code = await exited;
    if (code !== 0)
      throw new Error(`mysqldump failed: ${firstLine(dumpError)}`);
    return facts;
  });

  const artifacts: BackupArtifact[] = [];
  const sqlHash = await sha256File(path.join(folder, "db.sql.gz"));
  artifacts.push({ name: "db.sql.gz", ...sqlHash });

  let fileCount = 0;
  if (includeFiles && privateDir) {
    fileCount = await countFiles(privateDir);
    const archive = path.join(folder, "files.tar.gz");
    const tar = await runCommand("tar", [
      "-czf",
      archive,
      "-C",
      privateDir,
      ".",
    ]);
    if (tar.code !== 0) throw new Error(`tar failed: ${firstLine(tar.stderr)}`);
    await chmod(archive, 0o600);
    artifacts.push({ name: "files.tar.gz", ...(await sha256File(archive)) });
  }

  const result: BackupManifest = {
    format: BACKUP_FORMAT,
    createdAt: new Date().toISOString(),
    app: appInfo(),
    database: {
      name: target.database,
      serverVersion: manifest.serverVersion,
      migrations: manifest.migrations,
      tables: manifest.tables,
      triggers: manifest.triggers,
    },
    files: { included: includeFiles, count: fileCount },
    artifacts,
  };
  await writeFile(
    path.join(folder, "manifest.json"),
    `${JSON.stringify(result, null, 2)}\n`,
    { mode: 0o600 },
  );
  console.log(
    `PASS CREATED ${Object.keys(result.database.tables).length} tables, ${result.database.triggers} triggers, ${fileCount} files`,
  );

  if (keepValue !== undefined) {
    const names = (await readdir(parent, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
    for (const name of backupsToPrune(names, Number(keepValue))) {
      if (!existsSync(path.join(parent, name, "manifest.json"))) continue;
      await rm(path.join(parent, name), { recursive: true, force: true });
      console.log(`PRUNED ${name}`);
    }
  }
  return 0;
}

async function verifyFolder(folder: string): Promise<{
  manifest: BackupManifest;
  results: CheckResult[];
}> {
  const results: CheckResult[] = [];
  const raw: unknown = JSON.parse(
    readFileSync(path.join(folder, "manifest.json"), "utf8"),
  );
  if (!isBackupManifest(raw)) throw new Error("manifest.json is not valid");
  const manifest = raw;

  for (const artifact of manifest.artifacts) {
    const file = path.join(folder, artifact.name);
    if (!existsSync(file)) {
      results.push({ level: "FAIL", code: "MISSING", message: artifact.name });
      continue;
    }
    const actual = await sha256File(file);
    results.push(
      actual.sha256 === artifact.sha256 && actual.bytes === artifact.bytes
        ? { level: "PASS", code: "SHA256", message: artifact.name }
        : {
            level: "FAIL",
            code: "SHA256",
            message: `${artifact.name} changed`,
          },
    );
  }

  const scanner = createDumpScanner();
  const lines = createInterface({
    input: createReadStream(path.join(folder, "db.sql.gz")).pipe(
      createGunzip(),
    ),
    crlfDelay: Infinity,
  });
  for await (const line of lines) scanner.line(line);
  const summary = scanner.summary();
  const expectedTables = Object.keys(manifest.database.tables).sort();
  results.push(
    summary.tables.join(",") === expectedTables.join(",")
      ? {
          level: "PASS",
          code: "SQL_TABLES",
          message: `${summary.tables.length} tables`,
        }
      : {
          level: "FAIL",
          code: "SQL_TABLES",
          message: `dump has ${summary.tables.length} tables, manifest ${expectedTables.length}`,
        },
  );
  results.push(
    summary.triggers === manifest.database.triggers
      ? {
          level: "PASS",
          code: "SQL_TRIGGERS",
          message: `${summary.triggers} triggers`,
        }
      : {
          level: "FAIL",
          code: "SQL_TRIGGERS",
          message: `dump has ${summary.triggers} triggers, manifest ${manifest.database.triggers}`,
        },
  );
  results.push(
    summary.definers === 0
      ? { level: "PASS", code: "NO_DEFINER", message: "no DEFINER clauses" }
      : {
          level: "FAIL",
          code: "NO_DEFINER",
          message: `${summary.definers} DEFINER clauses left`,
        },
  );

  results.push(
    summary.unloadable === 0
      ? { level: "PASS", code: "TRIGGER_SYNTAX", message: "triggers load" }
      : {
          level: "FAIL",
          code: "TRIGGER_SYNTAX",
          message: `${summary.unloadable} trigger bodies end with ';' and will not load`,
        },
  );

  if (manifest.files.included) {
    const listing = await runCommand("tar", [
      "-tzf",
      path.join(folder, "files.tar.gz"),
    ]);
    const files = listing.stdout
      .split("\n")
      .filter((line) => line && !line.endsWith("/")).length;
    results.push(
      listing.code === 0 && files === manifest.files.count
        ? { level: "PASS", code: "FILES", message: `${files} files` }
        : {
            level: "FAIL",
            code: "FILES",
            message: `archive lists ${files} files, manifest ${manifest.files.count}`,
          },
    );
  }
  return { manifest, results };
}

async function verify(args: string[]) {
  const folder = args[0];
  if (!folder) throw new Error("Usage: backup:verify <backup-dir>");
  const { results } = await verifyFolder(folder);
  print(results);
  return results.some((result) => result.level === "FAIL") ? 2 : 0;
}

async function restore(args: string[]) {
  const folder = args[0];
  const targetUrl = option(args, "--target-url");
  const filesDir = option(args, "--files-dir");
  if (!folder || !targetUrl || !args.includes("--confirm-empty-target")) {
    throw new Error(
      "Usage: backup:restore <backup-dir> --target-url <mysql://...> --confirm-empty-target [--files-dir <dir>]",
    );
  }
  const { manifest, results } = await verifyFolder(folder);
  print(results);
  if (results.some((result) => result.level === "FAIL")) {
    console.log("FAIL RESTORE backup did not verify; nothing restored");
    return 2;
  }
  if (filesDir) {
    if (!manifest.files.included) throw new Error("This backup has no files");
    if (existsSync(filesDir) && (await readdir(filesDir)).length > 0) {
      throw new Error("--files-dir must be empty or not exist");
    }
  }

  const target = parseMysqlUrl(targetUrl);
  console.log(`restore into ${describeTarget(target)}`);
  const checks = await withDefaultsFile(target, async (defaults) => {
    const [[existing = "1"] = []] = await mysqlQuery(
      MYSQL,
      defaults,
      target.database,
      "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE()",
    );
    if (existing !== "0") {
      throw new Error("Target database is not empty; nothing restored");
    }
    const load = await runCommand(
      MYSQL,
      [`--defaults-extra-file=${defaults}`, target.database],
      createReadStream(path.join(folder, "db.sql.gz")).pipe(createGunzip()),
    );
    if (load.code !== 0) {
      throw new Error(
        `mysql restore failed: ${firstLine(load.stderr)} (the target now holds a partial restore: drop and recreate it before retrying)`,
      );
    }
    const facts = await readDatabaseFacts(MYSQL, defaults, target.database);
    return compareRestore(manifest, facts);
  });

  if (filesDir) {
    await mkdir(filesDir, { recursive: true, mode: 0o700 });
    const untar = await runCommand("tar", [
      "-xzf",
      path.join(folder, "files.tar.gz"),
      "-C",
      filesDir,
    ]);
    if (untar.code !== 0) {
      throw new Error(`tar failed: ${firstLine(untar.stderr)}`);
    }
    const count = await countFiles(filesDir);
    checks.push(
      count === manifest.files.count
        ? { level: "PASS", code: "FILES_RESTORED", message: `${count} files` }
        : {
            level: "FAIL",
            code: "FILES_RESTORED",
            message: `restored ${count} files, expected ${manifest.files.count}`,
          },
    );
    const info = await stat(filesDir);
    if ((info.mode & 0o077) !== 0) {
      checks.push({
        level: "WARN",
        code: "FILES_MODE",
        message: "restored folder is readable by other users",
      });
    }
  }
  print(checks);
  return checks.some((result) => result.level === "FAIL") ? 2 : 0;
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  const run =
    command === "create"
      ? create
      : command === "verify"
        ? verify
        : command === "restore"
          ? restore
          : null;
  if (!run) throw new Error("Usage: backup.ts create|verify|restore ...");
  process.exitCode = await run(args);
}

main().catch((error: unknown) => {
  console.error(
    `FAIL ${error instanceof Error ? error.message : "backup failed"}`,
  );
  process.exitCode = 1;
});
