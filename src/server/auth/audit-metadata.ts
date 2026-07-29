import "server-only";

import type { Prisma } from "@/generated/prisma/client";

const FORBIDDEN_METADATA_KEY_TERMS = [
  "password",
  "passwd",
  "pwd",
  "passwordhash",
  "token",
  "sessiontoken",
  "sessionid",
  "cookie",
  "authorization",
  "secret",
  "apikey",
  "credential",
  "connectionstring",
  "databaseurl",
  "privatekey",
  "clientsecret",
  "accesskey",
  "refreshkey",
] as const;
const MAX_METADATA_DEPTH = 5;
const MAX_METADATA_STRING_LENGTH = 1_000;
const MAX_METADATA_NODES = 256;
const MAX_METADATA_KEY_LENGTH = 128;
const MAX_SERIALIZED_METADATA_BYTES = 16 * 1024;

type JsonSafeValue =
  | boolean
  | number
  | string
  | null
  | JsonSafeValue[]
  | { [key: string]: JsonSafeValue };

type SanitizationContext = {
  activeObjects: WeakSet<object>;
  nodes: number;
};

export class AuditMetadataValidationError extends Error {
  readonly code = "INVALID_AUDIT_METADATA";

  constructor(message: string) {
    super(message);
    this.name = "AuditMetadataValidationError";
  }
}

function normalizeMetadataKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function assertMetadataKeyAllowed(key: string, path: string): void {
  const normalizedKey = normalizeMetadataKey(key);

  if (
    FORBIDDEN_METADATA_KEY_TERMS.some((term) => normalizedKey.includes(term))
  ) {
    throw new AuditMetadataValidationError(
      `Audit metadata contains a forbidden field at ${path}`,
    );
  }
}

function countNode(context: SanitizationContext): void {
  context.nodes += 1;

  if (context.nodes > MAX_METADATA_NODES) {
    throw new AuditMetadataValidationError(
      "Audit metadata exceeds the maximum node count",
    );
  }
}

function sanitizeValue(
  value: unknown,
  depth: number,
  path: string,
  context: SanitizationContext,
): JsonSafeValue {
  if (depth > MAX_METADATA_DEPTH) {
    throw new AuditMetadataValidationError(
      "Audit metadata exceeds the maximum nesting depth",
    );
  }

  countNode(context);

  if (value === null || typeof value === "boolean") {
    return value;
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new AuditMetadataValidationError(
        "Audit metadata contains a non-finite number",
      );
    }

    return value;
  }

  if (typeof value === "string") {
    if (value.length > MAX_METADATA_STRING_LENGTH) {
      throw new AuditMetadataValidationError(
        "Audit metadata contains a string above the maximum length",
      );
    }

    return value;
  }

  if (Array.isArray(value)) {
    if (context.activeObjects.has(value)) {
      throw new AuditMetadataValidationError(
        "Audit metadata contains a circular reference",
      );
    }

    context.activeObjects.add(value);

    try {
      return value.map((item, index) =>
        sanitizeValue(item, depth + 1, `${path}[${index}]`, context),
      );
    } finally {
      context.activeObjects.delete(value);
    }
  }

  if (typeof value === "object") {
    if (context.activeObjects.has(value)) {
      throw new AuditMetadataValidationError(
        "Audit metadata contains a circular reference",
      );
    }

    const prototype = Object.getPrototypeOf(value);

    if (prototype !== Object.prototype && prototype !== null) {
      throw new AuditMetadataValidationError(
        "Audit metadata contains an unsupported object",
      );
    }

    context.activeObjects.add(value);

    try {
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => {
          if (key.length > MAX_METADATA_KEY_LENGTH) {
            throw new AuditMetadataValidationError(
              `Audit metadata key is too long at ${path}`,
            );
          }

          const itemPath = path === "$" ? `$.${key}` : `${path}.${key}`;
          assertMetadataKeyAllowed(key, itemPath);
          return [key, sanitizeValue(item, depth + 1, itemPath, context)];
        }),
      );
    } finally {
      context.activeObjects.delete(value);
    }
  }

  throw new AuditMetadataValidationError(
    "Audit metadata contains an unsupported value",
  );
}

export function sanitizeAuditMetadata(
  value: unknown,
): Prisma.InputJsonValue | undefined {
  if (value === undefined) {
    return undefined;
  }

  const sanitized = sanitizeValue(value, 0, "$", {
    activeObjects: new WeakSet(),
    nodes: 0,
  });
  const serializedSize = Buffer.byteLength(JSON.stringify(sanitized), "utf8");

  if (serializedSize > MAX_SERIALIZED_METADATA_BYTES) {
    throw new AuditMetadataValidationError(
      "Audit metadata exceeds the maximum serialized size",
    );
  }

  return sanitized as Prisma.InputJsonValue;
}
