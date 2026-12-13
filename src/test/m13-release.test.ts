import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  contentSecurityPolicy,
  PAGE_HEADER_SOURCE,
  pageSecurityHeaders,
  securityHeaders,
} from "@/lib/security-headers";
import {
  LOGIN_IP_FAILURE_LIMIT,
  LOGIN_IP_WINDOW_MINUTES,
} from "@/server/auth/constants";
import { ipFailureWindowStart, ipIsThrottled } from "@/server/auth/login-state";
import {
  databaseAuthOptions,
  isLoopbackDatabaseHost,
} from "@/server/db/connection-auth";
import {
  backupDirName,
  backupsToPrune,
  BACKUP_FORMAT,
  compareRestore,
  createDumpScanner,
  describeTarget,
  isBackupManifest,
  mysqldumpArgs,
  mysqlDefaultsFile,
  parseMysqlUrl,
  prepareDumpLine,
  stripDefiner,
  type BackupManifest,
} from "@/server/ops/backup-core";
import {
  evaluatePreflight,
  grantFlags,
  type PreflightFacts,
} from "@/server/ops/preflight-core";

const root = process.cwd();
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

function listRoutes(folder: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(folder)) {
    const full = path.join(folder, name);
    if (statSync(full).isDirectory()) found.push(...listRoutes(full));
    else if (name === "route.ts") found.push(full);
  }
  return found;
}

describe("M13 R2: database auth options", () => {
  it("uses a configured server public key file", () => {
    expect(
      databaseAuthOptions({
        host: "db.internal",
        rsaPublicKeyPath: "/etc/mysql/public_key.pem",
        allowPublicKeyRetrieval: false,
      }),
    ).toEqual({ cachingRsaPublicKey: "/etc/mysql/public_key.pem" });
  });

  it("rejects relative paths and inline key text", () => {
    expect(() =>
      databaseAuthOptions({
        host: "127.0.0.1",
        rsaPublicKeyPath: "public_key.pem",
        allowPublicKeyRetrieval: false,
      }),
    ).toThrow();
    expect(() =>
      databaseAuthOptions({
        host: "127.0.0.1",
        rsaPublicKeyPath: "-----BEGIN PUBLIC KEY----- abc",
        allowPublicKeyRetrieval: false,
      }),
    ).toThrow();
  });

  it("allows key retrieval only for a loopback database", () => {
    expect(
      databaseAuthOptions({
        host: "127.0.0.1",
        allowPublicKeyRetrieval: true,
      }),
    ).toEqual({ allowPublicKeyRetrieval: true });
    expect(() =>
      databaseAuthOptions({ host: "10.0.0.5", allowPublicKeyRetrieval: true }),
    ).toThrow();
    expect(isLoopbackDatabaseHost("localhost")).toBe(true);
    expect(isLoopbackDatabaseHost("::1")).toBe(true);
    expect(isLoopbackDatabaseHost("127.0.0.2")).toBe(false);
  });

  it("changes nothing by default", () => {
    expect(
      databaseAuthOptions({
        host: "127.0.0.1",
        allowPublicKeyRetrieval: false,
      }),
    ).toEqual({});
  });

  it("is wired into the Prisma adapter and the env schema", () => {
    expect(read("src/server/db/prisma.ts")).toContain("databaseAuthOptions(");
    const env = read("src/lib/env.ts");
    expect(env).toContain("DB_RSA_PUBLIC_KEY_PATH");
    expect(env).toContain("DB_ALLOW_PUBLIC_KEY_RETRIEVAL");
    const example = read(".env.example");
    expect(example).toContain("DB_RSA_PUBLIC_KEY_PATH=");
    expect(example).toContain('DB_ALLOW_PUBLIC_KEY_RETRIEVAL="false"');
  });
});

describe("M13 S1: security headers", () => {
  it("locks pages to same-origin content and forbids framing", () => {
    const csp = contentSecurityPolicy(true);
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).not.toMatch(/https?:/);
    expect(contentSecurityPolicy(false)).toContain("'unsafe-eval'");
  });

  it("sends HSTS only in production", () => {
    const keys = (production: boolean) =>
      securityHeaders(production).map((header) => header.key);
    expect(keys(true)).toContain("Strict-Transport-Security");
    expect(keys(false)).not.toContain("Strict-Transport-Security");
    expect(keys(true)).toEqual(
      expect.arrayContaining([
        "X-Content-Type-Options",
        "X-Frame-Options",
        "Referrer-Policy",
        "Permissions-Policy",
        "Cross-Origin-Opener-Policy",
      ]),
    );
  });

  it("keeps the page CSP off API routes so download sandboxes survive", () => {
    expect(
      securityHeaders(true).some(
        (header) => header.key === "Content-Security-Policy",
      ),
    ).toBe(false);
    expect(pageSecurityHeaders(true)[0]?.key).toBe("Content-Security-Policy");
    const pattern = new RegExp(
      `^${PAGE_HEADER_SOURCE.replace("/:path", "/")}$`,
    );
    expect(pattern.test("/dashboard/vehicles")).toBe(true);
    expect(pattern.test("/")).toBe(true);
    expect(pattern.test("/api/attachments/abc")).toBe(false);
    expect(read("src/app/api/attachments/[attachmentId]/route.ts")).toContain(
      "sandbox",
    );
  });

  it("is applied from next.config.ts", () => {
    const config = read("next.config.ts");
    expect(config).toContain("securityHeaders(");
    expect(config).toContain("source: PAGE_HEADER_SOURCE");
    expect(config).toContain("poweredByHeader: false");
  });
});

describe("M13 S2: per-IP login throttle", () => {
  it("refuses an IP at the limit within the window", () => {
    expect(LOGIN_IP_FAILURE_LIMIT).toBe(20);
    expect(LOGIN_IP_WINDOW_MINUTES).toBe(15);
    expect(ipIsThrottled(LOGIN_IP_FAILURE_LIMIT - 1)).toBe(false);
    expect(ipIsThrottled(LOGIN_IP_FAILURE_LIMIT)).toBe(true);
    const now = new Date("2026-12-13T10:00:00.000Z");
    expect(ipFailureWindowStart(now).toISOString()).toBe(
      "2026-12-13T09:45:00.000Z",
    );
  });

  it("checks the IP before reading the body or any password", () => {
    const route = read("src/app/api/auth/login/route.ts");
    const throttle = route.indexOf("ipIsThrottled(");
    expect(throttle).toBeGreaterThan(-1);
    expect(throttle).toBeLessThan(route.indexOf("request.json()"));
    expect(route).toMatch(/ipAddress: context\.ipAddress,\s+success: false/);
    expect(route).toContain("429");
  });
});

describe("M13 S5: every API route is authenticated", () => {
  const PUBLIC_ROUTES = new Set(["health", "auth/login", "auth/logout"]);
  const AUTH_MARKERS = [
    /with[A-Z][A-Za-z]*Route(<[^>]*>)?\(/,
    /require[A-Z][A-Za-z]*ActorSnapshot\(/,
    /requireAuthenticatedUser\(/,
  ];
  const routes = listRoutes(path.join(root, "src/app/api"));

  it("finds the API routes", () => {
    expect(routes.length).toBeGreaterThan(80);
  });

  it.each(routes.map((file) => [path.relative(root, file)]))("%s", (file) => {
    const name = path
      .dirname(file)
      .replace(/^src\/app\/api\//, "")
      .replace(/\\/g, "/");
    const source = read(file);
    if (PUBLIC_ROUTES.has(name)) return;
    expect(AUTH_MARKERS.some((marker) => marker.test(source))).toBe(true);
    const mutates =
      /export (async function|const) (POST|PATCH|PUT|DELETE)\b/.test(source);
    if (mutates && !/with[A-Z][A-Za-z]*Route(<[^>]*>)?\(/.test(source)) {
      expect(source).toContain("isTrustedRequestOrigin(");
    }
  });

  it("logout still checks the request origin", () => {
    expect(read("src/app/api/auth/logout/route.ts")).toContain(
      "isTrustedRequestOrigin(",
    );
  });
});

describe("M13 B1–B3: backup helpers", () => {
  it("parses a database URL and never describes it with credentials", () => {
    const target = parseMysqlUrl(
      "mysql://app%40x:p%3Ass%22w@127.0.0.1:3317/fcg_test",
    );
    expect(target).toEqual({
      host: "127.0.0.1",
      port: 3317,
      user: "app@x",
      password: 'p:ss"w',
      database: "fcg_test",
    });
    expect(describeTarget(target)).toBe("127.0.0.1:3317/fcg_test");
    expect(() => parseMysqlUrl("postgres://a:b@h/db")).toThrow();
    expect(() => parseMysqlUrl("mysql://a:b@h/")).toThrow();
    expect(() => parseMysqlUrl("mysql://a:b@h/db;drop")).toThrow();
  });

  it("keeps the password out of command lines", () => {
    const target = parseMysqlUrl("mysql://app:se%22cret@db:3306/fcg");
    const file = mysqlDefaultsFile(target);
    expect(file).toContain('password="se\\"cret"');
    expect(mysqldumpArgs("fcg").join(" ")).not.toContain("cret");
    expect(mysqldumpArgs("fcg")).toEqual(
      expect.arrayContaining([
        "--single-transaction",
        "--triggers",
        "--hex-blob",
        "--set-gtid-purged=OFF",
      ]),
    );
    expect(() => mysqlDefaultsFile({ ...target, password: "a\nb" })).toThrow();
  });

  it("strips DEFINER clauses (R1)", () => {
    expect(
      stripDefiner(
        "/*!50003 CREATE*/ /*!50017 DEFINER=`app`@`127.0.0.1`*/ /*!50003 TRIGGER `t` BEFORE DELETE ON `x` FOR EACH ROW",
      ),
    ).toBe(
      "/*!50003 CREATE*/ /*!50003 TRIGGER `t` BEFORE DELETE ON `x` FOR EACH ROW",
    );
    expect(stripDefiner("CREATE DEFINER=`root`@`%` VIEW v")).toBe(
      "CREATE VIEW v",
    );
  });

  it("drops the final ';' of trigger bodies so dumps load", () => {
    expect(
      prepareDumpLine("SET MESSAGE_TEXT = 'Records cannot be deleted'; */;;"),
    ).toBe("SET MESSAGE_TEXT = 'Records cannot be deleted' */;;");
    expect(prepareDumpLine("END */;;")).toBe("END */;;");
    expect(prepareDumpLine("INSERT INTO `x` VALUES ('a;b');")).toBe(
      "INSERT INTO `x` VALUES ('a;b');",
    );
  });

  it("scans a dump for tables, triggers and leftovers", () => {
    const scanner = createDumpScanner();
    for (const line of [
      "CREATE TABLE `B` (",
      "CREATE TABLE `A` (",
      "/*!50003 CREATE*/ /*!50003 TRIGGER `t1` BEFORE DELETE ON `a` FOR EACH ROW SIGNAL SQLSTATE '45000'",
      "SET MESSAGE_TEXT = 'x'; */;;",
      "/*!50003 CREATE*/ /*!50017 DEFINER=`u`@`h`*/ /*!50003 TRIGGER `t2` AFTER INSERT ON `b` FOR EACH ROW BEGIN",
    ]) {
      scanner.line(line);
    }
    expect(scanner.summary()).toEqual({
      tables: ["A", "B"],
      triggers: 2,
      definers: 1,
      unloadable: 1,
    });
  });

  it("names backup folders and prunes only its own", () => {
    expect(backupDirName(new Date("2026-12-13T02:35:14.123Z"))).toBe(
      "fcg-backup-20261213T023514Z",
    );
    expect(
      backupsToPrune(
        [
          "fcg-backup-20261211T000000Z",
          "other",
          "fcg-backup-20261213T000000Z",
          "fcg-backup-20261212T000000Z",
        ],
        2,
      ),
    ).toEqual(["fcg-backup-20261211T000000Z"]);
    expect(() => backupsToPrune([], 0)).toThrow();
  });

  const manifest: BackupManifest = {
    format: BACKUP_FORMAT,
    createdAt: "2026-12-13T02:35:14.000Z",
    app: { version: "0.1.0", commit: null },
    database: {
      name: "fcg",
      serverVersion: "8.4.13",
      migrations: ["a", "b"],
      tables: { User: 2, Vehicle: 3 },
      triggers: 5,
    },
    files: { included: true, count: 1 },
    artifacts: [{ name: "db.sql.gz", bytes: 10, sha256: "a".repeat(64) }],
  };

  it("validates manifests", () => {
    expect(isBackupManifest(manifest)).toBe(true);
    expect(isBackupManifest({ ...manifest, format: "x" })).toBe(false);
    expect(
      isBackupManifest({
        ...manifest,
        artifacts: [
          { name: "../etc/passwd", bytes: 1, sha256: "a".repeat(64) },
        ],
      }),
    ).toBe(false);
  });

  it("compares a restore with its manifest", () => {
    const same = compareRestore(manifest, {
      migrations: ["a", "b"],
      tables: { User: 2, Vehicle: 3 },
      triggers: 5,
    });
    expect(same.every((result) => result.level === "PASS")).toBe(true);
    const different = compareRestore(manifest, {
      migrations: ["a"],
      tables: { User: 2 },
      triggers: 4,
    });
    expect(different.map((result) => result.level)).toEqual([
      "FAIL",
      "FAIL",
      "WARN",
    ]);
  });

  it("restore never defaults to DATABASE_URL and needs an explicit flag", () => {
    const script = read("scripts/backup.ts");
    const restore = script.slice(script.indexOf("async function restore"));
    expect(restore).toContain('option(args, "--target-url")');
    expect(restore).toContain("--confirm-empty-target");
    expect(restore).not.toContain("DATABASE_URL");
    expect(restore).toContain("Target database is not empty");
  });
});

describe("M13 P1: deploy preflight", () => {
  const base: PreflightFacts = {
    envError: null,
    production: true,
    keys: { ai: "OK", notify: true, vapid: true },
    directories: [
      {
        name: "PRIVATE_UPLOAD_DIR",
        exists: true,
        writable: true,
        openToOthers: false,
        insidePublic: false,
      },
    ],
    backupDir: { set: true, writable: true },
    database: {
      connected: true,
      version: "8.4.13",
      logBin: true,
      trustFunctionCreators: true,
      hasSuper: false,
      hasTrigger: true,
      applied: ["m1", "m2"],
      failed: 0,
    },
    localMigrations: ["m1", "m2"],
    dbAuth: { rsaKeyPath: true, rsaKeyReadable: true, retrieval: false },
    mysqldump: "mysqldump Ver 8.4",
  };
  const levels = (facts: PreflightFacts) =>
    Object.fromEntries(
      evaluatePreflight(facts).map((result) => [result.code, result.level]),
    );

  it("passes a ready server", () => {
    expect(
      evaluatePreflight(base).every((result) => result.level === "PASS"),
    ).toBe(true);
  });

  it("fails R1 when triggers cannot be created and migrations are pending", () => {
    const facts: PreflightFacts = {
      ...base,
      database: { ...base.database, trustFunctionCreators: false } as never,
      localMigrations: ["m1", "m2", "m3"],
    };
    expect(levels(facts).R1_TRIGGERS).toBe("FAIL");
    expect(levels(facts).MIGRATIONS).toBe("WARN");
  });

  it("flags unknown or failed migrations and R2 settings", () => {
    expect(levels({ ...base, localMigrations: ["m1"] }).MIGRATIONS).toBe(
      "FAIL",
    );
    expect(
      levels({
        ...base,
        database: { ...base.database, failed: 1 } as never,
      }).MIGRATIONS,
    ).toBe("FAIL");
    expect(
      levels({
        ...base,
        dbAuth: { rsaKeyPath: false, rsaKeyReadable: false, retrieval: false },
      }).R2_DB_AUTH,
    ).toBe("WARN");
    expect(
      levels({
        ...base,
        directories: [{ ...base.directories[0]!, insidePublic: true }],
      }).PRIVATE_UPLOAD_DIR,
    ).toBe("FAIL");
  });

  it("never echoes secret values", () => {
    const output = evaluatePreflight({
      ...base,
      envError: "DATABASE_URL: Invalid URL",
      database: { connected: false, error: "cannot connect or query" },
    })
      .map((result) => result.message)
      .join("\n");
    expect(output).not.toMatch(/mysql:\/\/|password|BEGIN/);
    const script = read("scripts/deploy-preflight.ts");
    expect(script).not.toMatch(/console\.log\([^)]*process\.env/);
    expect(script).not.toContain("$queryRawUnsafe");
  });

  it("reads privileges from SHOW GRANTS", () => {
    expect(
      grantFlags([
        "GRANT USAGE ON *.* TO `app`@`127.0.0.1`",
        "GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, TRIGGER ON `fcg`.* TO `app`@`127.0.0.1`",
      ]),
    ).toEqual({ hasSuper: false, hasTrigger: true });
    expect(
      grantFlags(["GRANT ALL PRIVILEGES ON *.* TO `root`@`localhost`"]),
    ).toEqual({ hasSuper: true, hasTrigger: true });
  });
});

describe("M13: operations scripts", () => {
  it("are registered without new dependencies", () => {
    const pkg = JSON.parse(read("package.json")) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts["backup:create"]).toBe("tsx scripts/backup.ts create");
    expect(pkg.scripts["backup:verify"]).toBe("tsx scripts/backup.ts verify");
    expect(pkg.scripts["backup:restore"]).toBe("tsx scripts/backup.ts restore");
    expect(pkg.scripts["deploy:preflight"]).toContain(
      "scripts/deploy-preflight.ts",
    );
  });

  it("write backups owner-only", () => {
    const script = read("scripts/backup.ts");
    expect(script).toContain("mode: 0o700");
    expect(script).toContain("mode: 0o600");
    expect(read("src/server/ops/backup-io.ts")).toContain("mode: 0o600");
  });
});
