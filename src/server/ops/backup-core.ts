/**
 * M13 backup / restore helpers that do no I/O, so they can be unit tested.
 * The scripts in scripts/backup-*.ts do the file and process work.
 */

export const BACKUP_FORMAT = "fcg-backup/1";
export const BACKUP_DIR_PATTERN = /^fcg-backup-\d{8}T\d{6}Z$/;

export type DatabaseTarget = {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
};

export type BackupArtifact = { name: string; bytes: number; sha256: string };

export type BackupManifest = {
  format: typeof BACKUP_FORMAT;
  createdAt: string;
  app: { version: string; commit: string | null };
  database: {
    name: string;
    serverVersion: string;
    migrations: string[];
    tables: Record<string, number>;
    triggers: number;
  };
  files: { included: boolean; count: number };
  artifacts: BackupArtifact[];
};

/** Parses a mysql:// URL. Never put the result in logs: it holds the password. */
export function parseMysqlUrl(value: string): DatabaseTarget {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Database URL is not a valid URL");
  }
  if (url.protocol !== "mysql:") {
    throw new Error("Database URL must use mysql://");
  }
  const database = decodeURIComponent(url.pathname.replace(/^\/+/, ""));
  if (!url.hostname || !url.username || !database || database.includes("/")) {
    throw new Error("Database URL needs a host, a user and a database name");
  }
  if (!/^[A-Za-z0-9_$-]{1,64}$/.test(database)) {
    throw new Error("Database name contains unsupported characters");
  }
  const port = url.port ? Number.parseInt(url.port, 10) : 3306;
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error("Database URL has an invalid port");
  }
  return {
    host: url.hostname.replace(/^\[|\]$/g, ""),
    port,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database,
  };
}

/** A description of the target that is safe to print (no user or password). */
export function describeTarget(target: DatabaseTarget): string {
  return `${target.host}:${target.port}/${target.database}`;
}

function quoteOptionValue(value: string): string {
  if (/[\r\n\0]/.test(value)) {
    throw new Error("Database credentials must not contain line breaks");
  }
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/**
 * Content of a --defaults-extra-file, so the password never appears in a
 * command line (visible in `ps`). Write it with mode 0600 and delete it.
 */
export function mysqlDefaultsFile(target: DatabaseTarget): string {
  return [
    "[client]",
    `host=${quoteOptionValue(target.host)}`,
    `port=${target.port}`,
    `user=${quoteOptionValue(target.user)}`,
    `password=${quoteOptionValue(target.password)}`,
    "default-character-set=utf8mb4",
    "",
  ].join("\n");
}

/** mysqldump arguments (after --defaults-extra-file). */
export function mysqldumpArgs(database: string): string[] {
  return [
    "--single-transaction",
    "--quick",
    "--triggers",
    "--hex-blob",
    "--no-tablespaces",
    "--set-gtid-purged=OFF",
    "--default-character-set=utf8mb4",
    database,
  ];
}

const DEFINER_COMMENT = /\/\*!50017 DEFINER=`[^`]*`@`[^`]*`\s*\*\/\s?/g;
const DEFINER_CLAUSE = /\bDEFINER=`[^`]*`@`[^`]*`\s?/g;

/**
 * Removes DEFINER clauses (R1): restoring a trigger whose definer is another
 * account needs SUPER / SET_USER_ID; without it the trigger belongs to the
 * account that restores it.
 */
export function stripDefiner(line: string): string {
  return line.replace(DEFINER_COMMENT, "").replace(DEFINER_CLAUSE, "");
}

// mysqldump wraps each trigger as `/*!50003 ... */;;`. Many FCG triggers were
// created with a trailing `;` in their body (for example `SIGNAL ...;`), and
// the server then reads that `;` as the end of the statement inside the
// version comment, so a plain dump fails to load (1064). Dropping that final
// terminator does not change what the trigger does.
const TRIGGER_BODY_TERMINATOR = /;\s*\*\/;;$/;

/** Line fix-ups applied to every dump line before it is stored. */
export function prepareDumpLine(line: string): string {
  return stripDefiner(line).replace(TRIGGER_BODY_TERMINATOR, " */;;");
}

export function backupDirName(now: Date): string {
  const stamp = now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
  return `fcg-backup-${stamp}`;
}

/** Oldest backup folders beyond the newest `keep`; only names this tool makes. */
export function backupsToPrune(names: string[], keep: number): string[] {
  if (!Number.isInteger(keep) || keep < 1) {
    throw new Error("--keep must be a positive whole number");
  }
  const ours = names.filter((name) => BACKUP_DIR_PATTERN.test(name)).sort();
  return ours.slice(0, Math.max(0, ours.length - keep));
}

export function isBackupManifest(value: unknown): value is BackupManifest {
  if (typeof value !== "object" || value === null) return false;
  const manifest = value as Partial<BackupManifest>;
  return (
    manifest.format === BACKUP_FORMAT &&
    typeof manifest.createdAt === "string" &&
    typeof manifest.database?.name === "string" &&
    Array.isArray(manifest.database?.migrations) &&
    typeof manifest.database?.tables === "object" &&
    Array.isArray(manifest.artifacts) &&
    manifest.artifacts.every(
      (artifact) =>
        typeof artifact.name === "string" &&
        /^[a-z0-9._-]+$/.test(artifact.name) &&
        typeof artifact.sha256 === "string" &&
        /^[a-f0-9]{64}$/.test(artifact.sha256),
    )
  );
}

export type SqlDumpSummary = {
  tables: string[];
  triggers: number;
  definers: number;
  unloadable: number;
};

/** Collects table and trigger names from a dump, one line at a time. */
export function createDumpScanner() {
  const tables = new Set<string>();
  let triggers = 0;
  let definers = 0;
  let unloadable = 0;
  return {
    line(line: string) {
      const table = /^CREATE TABLE `([^`]+)`/.exec(line);
      if (table) tables.add(table[1]!);
      if (/\bTRIGGER `[^`]+` (BEFORE|AFTER) /.test(line)) triggers += 1;
      if (/DEFINER=/.test(line)) definers += 1;
      if (TRIGGER_BODY_TERMINATOR.test(line)) unloadable += 1;
    },
    summary(): SqlDumpSummary {
      return { tables: [...tables].sort(), triggers, definers, unloadable };
    },
  };
}

export type CheckLevel = "PASS" | "WARN" | "FAIL";
export type CheckResult = { level: CheckLevel; code: string; message: string };

/** Compares a restored database with its manifest. */
export function compareRestore(
  manifest: BackupManifest,
  restored: {
    migrations: string[];
    tables: Record<string, number>;
    triggers: number;
  },
): CheckResult[] {
  const results: CheckResult[] = [];
  const sameMigrations =
    manifest.database.migrations.join("\n") === restored.migrations.join("\n");
  results.push(
    sameMigrations
      ? {
          level: "PASS",
          code: "MIGRATIONS",
          message: `${restored.migrations.length} migrations`,
        }
      : {
          level: "FAIL",
          code: "MIGRATIONS",
          message: "applied migrations differ from the backup",
        },
  );
  results.push(
    restored.triggers === manifest.database.triggers
      ? {
          level: "PASS",
          code: "TRIGGERS",
          message: `${restored.triggers} triggers`,
        }
      : {
          level: "FAIL",
          code: "TRIGGERS",
          message: `expected ${manifest.database.triggers} triggers, found ${restored.triggers}`,
        },
  );
  const differences: string[] = [];
  for (const [table, count] of Object.entries(manifest.database.tables)) {
    if (restored.tables[table] === undefined) {
      differences.push(`${table}: missing`);
    } else if (restored.tables[table] !== count) {
      differences.push(`${table}: ${count} -> ${restored.tables[table]}`);
    }
  }
  results.push(
    differences.length === 0
      ? {
          level: "PASS",
          code: "ROW_COUNTS",
          message: `${Object.keys(manifest.database.tables).length} tables match`,
        }
      : {
          // Counts are read next to (not inside) the dump's snapshot, so a
          // write during the backup shows here; check before trusting it.
          level: "WARN",
          code: "ROW_COUNTS",
          message: differences.slice(0, 10).join("; "),
        },
  );
  return results;
}
