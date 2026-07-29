import "server-only";

import { createHash, randomBytes } from "node:crypto";

import {
  SESSION_TOKEN_BYTES,
  SESSION_TOKEN_LENGTH,
} from "@/server/auth/constants";

const TOKEN_PATTERN = /^[A-Za-z0-9_-]+$/;

export function createSessionToken(): string {
  return randomBytes(SESSION_TOKEN_BYTES).toString("base64url");
}

export function isValidSessionToken(token: unknown): token is string {
  return (
    typeof token === "string" &&
    token.length === SESSION_TOKEN_LENGTH &&
    TOKEN_PATTERN.test(token)
  );
}

export function hashSessionToken(token: string): string | null {
  if (!isValidSessionToken(token)) {
    return null;
  }

  return createHash("sha256").update(token, "utf8").digest("hex");
}
