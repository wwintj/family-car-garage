import type { CheckResult } from "@/server/ops/backup-core";

/**
 * M13 deploy preflight: turns facts gathered by scripts/deploy-preflight.ts
 * into PASS / WARN / FAIL lines. Facts hold no secrets, only booleans,
 * versions and counts, so the output is safe to share.
 */
export type DirectoryFact = {
  name: string;
  exists: boolean;
  writable: boolean;
  openToOthers: boolean;
  insidePublic: boolean;
};

export type PreflightFacts = {
  envError: string | null;
  production: boolean;
  keys: { ai: "OK" | "MISSING" | "INVALID"; notify: boolean; vapid: boolean };
  directories: DirectoryFact[];
  backupDir: { set: boolean; writable: boolean };
  database:
    | { connected: false; error: string }
    | {
        connected: true;
        version: string;
        logBin: boolean;
        trustFunctionCreators: boolean;
        hasSuper: boolean;
        hasTrigger: boolean;
        applied: string[];
        failed: number;
      };
  localMigrations: string[];
  dbAuth: {
    rsaKeyPath: boolean;
    rsaKeyReadable: boolean;
    retrieval: boolean;
  };
  mysqldump: string | null;
};

const pass = (code: string, message: string): CheckResult => ({
  level: "PASS",
  code,
  message,
});
const warn = (code: string, message: string): CheckResult => ({
  level: "WARN",
  code,
  message,
});
const fail = (code: string, message: string): CheckResult => ({
  level: "FAIL",
  code,
  message,
});

export function evaluatePreflight(facts: PreflightFacts): CheckResult[] {
  const results: CheckResult[] = [];

  results.push(
    facts.envError
      ? fail("ENV", facts.envError)
      : pass("ENV", "server environment is valid"),
  );
  if (!facts.production) {
    results.push(warn("NODE_ENV", "NODE_ENV is not production"));
  }

  results.push(
    facts.keys.ai === "OK"
      ? pass("AI_MASTER_KEY", "set")
      : facts.keys.ai === "MISSING"
        ? warn("AI_MASTER_KEY", "missing: AI provider keys cannot be saved")
        : fail("AI_MASTER_KEY", "invalid: must be base64 of 32 bytes"),
  );
  results.push(
    facts.keys.notify
      ? pass("NOTIFY_MASTER_KEY", "set")
      : warn(
          "NOTIFY_MASTER_KEY",
          "missing or invalid: notification channels are unavailable",
        ),
  );
  results.push(
    facts.keys.vapid
      ? pass("WEB_PUSH", "VAPID keys set")
      : warn("WEB_PUSH", "VAPID keys missing: browser push is unavailable"),
  );

  for (const directory of facts.directories) {
    if (!directory.exists || !directory.writable) {
      results.push(
        fail(directory.name, "missing or not writable by this user"),
      );
    } else if (directory.insidePublic) {
      results.push(fail(directory.name, "must not be inside public/"));
    } else if (directory.openToOthers) {
      results.push(
        warn(directory.name, "readable by other users (use chmod 700)"),
      );
    } else {
      results.push(pass(directory.name, "ok"));
    }
  }
  results.push(
    !facts.backupDir.set
      ? warn("BACKUP_DIR", "not set: pass --out to backup:create")
      : facts.backupDir.writable
        ? pass("BACKUP_DIR", "ok")
        : fail("BACKUP_DIR", "not writable"),
  );
  results.push(
    facts.mysqldump
      ? pass("MYSQLDUMP", facts.mysqldump)
      : warn("MYSQLDUMP", "mysqldump not found: backups will fail"),
  );

  if (facts.dbAuth.rsaKeyPath) {
    results.push(
      facts.dbAuth.rsaKeyReadable
        ? pass("R2_DB_AUTH", "server public key file configured")
        : fail(
            "R2_DB_AUTH",
            "DB_RSA_PUBLIC_KEY_PATH is not a readable public key file",
          ),
    );
  } else if (facts.dbAuth.retrieval) {
    results.push(pass("R2_DB_AUTH", "public key retrieval (loopback only)"));
  } else {
    results.push(
      warn(
        "R2_DB_AUTH",
        "after a MySQL restart caching_sha2_password logins can fail (503); set DB_RSA_PUBLIC_KEY_PATH",
      ),
    );
  }

  const database = facts.database;
  if (!database.connected) {
    results.push(fail("DB_CONNECT", database.error));
    return results;
  }
  results.push(pass("DB_CONNECT", `MySQL ${database.version}`));
  if (!/^8\./.test(database.version)) {
    results.push(warn("DB_VERSION", "expected MySQL 8"));
  }

  const applied = new Set(database.applied);
  const local = new Set(facts.localMigrations);
  const pending = facts.localMigrations.filter((name) => !applied.has(name));
  const unknown = database.applied.filter((name) => !local.has(name));
  if (database.failed > 0) {
    results.push(
      fail(
        "MIGRATIONS",
        `${database.failed} failed migration(s) recorded: resolve before deploying`,
      ),
    );
  } else if (unknown.length > 0) {
    results.push(
      fail(
        "MIGRATIONS",
        `database has ${unknown.length} migration(s) this code does not know`,
      ),
    );
  } else if (pending.length > 0) {
    results.push(
      warn(
        "MIGRATIONS",
        `${pending.length} pending: back up first, then prisma migrate deploy`,
      ),
    );
  } else {
    results.push(pass("MIGRATIONS", `${applied.size} applied, none pending`));
  }

  // R1: with binary logging on, creating triggers needs SUPER (or
  // SET_USER_ID) unless log_bin_trust_function_creators is enabled.
  const triggersBlocked =
    database.logBin && !database.trustFunctionCreators && !database.hasSuper;
  if (triggersBlocked) {
    results.push(
      (pending.length > 0 ? fail : warn)(
        "R1_TRIGGERS",
        "binary logging is on: enable log_bin_trust_function_creators or migrate with an admin account",
      ),
    );
  } else {
    results.push(pass("R1_TRIGGERS", "triggers can be created"));
  }
  if (!database.hasTrigger) {
    results.push(
      (pending.length > 0 ? fail : warn)(
        "TRIGGER_PRIVILEGE",
        "this account lacks the TRIGGER privilege needed by migrations",
      ),
    );
  }
  return results;
}

/** Reads SHOW GRANTS lines into the two privileges that matter here. */
export function grantFlags(grants: string[]): {
  hasSuper: boolean;
  hasTrigger: boolean;
} {
  const text = grants.join("\n").toUpperCase();
  const all = /GRANT ALL PRIVILEGES ON \*\.\*/.test(text);
  return {
    hasSuper: all || /\bSUPER\b|\bSET_USER_ID\b|\bSET_ANY_DEFINER\b/.test(text),
    hasTrigger:
      /GRANT ALL PRIVILEGES ON/.test(text) || /\bTRIGGER\b/.test(text),
  };
}
