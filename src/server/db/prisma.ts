import "server-only";

import { PrismaMariaDb } from "@prisma/adapter-mariadb";

import { Prisma, PrismaClient } from "@/generated/prisma/client";
import { getServerEnv } from "@/lib/env";
import { databaseAuthOptions } from "@/server/db/connection-auth";
import { getOrCreateSingleton } from "@/server/db/lazy-singleton";

// The adapter also accepts a URL string or a ready pool; we always pass options.
type MariaDbConnectionConfig = Exclude<
  ConstructorParameters<typeof PrismaMariaDb>[0],
  string | { getConnection: unknown }
>;

function decodeUrlComponent(value: string, fieldName: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new Error(`DATABASE_URL contains an invalid encoded ${fieldName}`);
  }
}

function parseDatabaseUrl(
  databaseUrl: string,
  connectionLimit: number,
): MariaDbConnectionConfig {
  const url = new URL(databaseUrl);

  if (url.protocol !== "mysql:") {
    throw new Error("DATABASE_URL must use the mysql:// protocol");
  }

  const database = decodeUrlComponent(
    url.pathname.replace(/^\/+/, ""),
    "database name",
  );

  if (!url.hostname || !url.username || !database) {
    throw new Error(
      "DATABASE_URL must include a host, username, and database name",
    );
  }

  const port = url.port ? Number.parseInt(url.port, 10) : 3306;

  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error("DATABASE_URL contains an invalid port");
  }

  return {
    host: url.hostname,
    port,
    user: decodeUrlComponent(url.username, "username"),
    password: decodeUrlComponent(url.password, "password"),
    database,
    connectionLimit,
  };
}

export class AuditLogImmutableError extends Error {
  readonly code = "AUDIT_LOG_IMMUTABLE";

  constructor() {
    super("AuditLog records are immutable");
    this.name = "AuditLogImmutableError";
  }
}

const blockedAuditLogOperations = new Set([
  "update",
  "updateMany",
  "delete",
  "deleteMany",
  "upsert",
]);

export function assertAuditLogOperationAllowed(operation: string): void {
  if (blockedAuditLogOperations.has(operation)) {
    throw new AuditLogImmutableError();
  }
}

const auditLogImmutabilityExtension = Prisma.defineExtension({
  name: "audit-log-immutability",
  query: {
    auditLog: {
      async $allOperations({ operation, args, query }) {
        assertAuditLogOperationAllowed(operation);
        return query(args);
      },
    },
  },
});

function createPrismaClient() {
  const env = getServerEnv();
  const connection = parseDatabaseUrl(
    env.DATABASE_URL,
    env.DB_CONNECTION_LIMIT,
  );
  const adapter = new PrismaMariaDb({
    ...connection,
    ...databaseAuthOptions({
      host: connection.host ?? "",
      rsaPublicKeyPath: env.DB_RSA_PUBLIC_KEY_PATH,
      allowPublicKeyRetrieval: env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === "true",
    }),
  });

  return new PrismaClient({ adapter }).$extends(
    auditLogImmutabilityExtension,
  ) as unknown as PrismaClient;
}

const globalForPrisma = globalThis as unknown as {
  familyCarGaragePrisma: {
    value?: ReturnType<typeof createPrismaClient>;
  };
};

export function getPrismaClient() {
  globalForPrisma.familyCarGaragePrisma ??= {};
  return getOrCreateSingleton(
    globalForPrisma.familyCarGaragePrisma,
    createPrismaClient,
  );
}
