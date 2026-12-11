import "server-only";

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

/**
 * Provider API keys are encrypted with AES-256-GCM under a master key that
 * only exists in the server environment (AI_MASTER_KEY, base64 of 32 bytes).
 * The master key is never stored in the database or in Git.
 */
const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const KEY_BYTES = 32;
const AAD = Buffer.from("fcg-ai-provider-key:v1", "utf8");

export type EncryptedSecret = {
  ciphertext: string;
  iv: string;
  authTag: string;
  keyId: string;
  last4: string;
};

export type MasterKeyStatus =
  | { status: "OK"; keyId: string }
  | { status: "MISSING" }
  | { status: "INVALID" };

export class SecretDecryptionError extends Error {
  readonly code: "KEY_MISMATCH" | "CORRUPT";

  constructor(code: "KEY_MISMATCH" | "CORRUPT") {
    super(code);
    this.name = "SecretDecryptionError";
    this.code = code;
  }
}

function parseMasterKey(value: string | undefined): Buffer | null | "INVALID" {
  if (!value || value.trim() === "") {
    return null;
  }

  const trimmed = value.trim();

  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(trimmed)) {
    return "INVALID";
  }

  const key = Buffer.from(trimmed, "base64");
  return key.length === KEY_BYTES ? key : "INVALID";
}

function keyIdFor(key: Buffer): string {
  return createHash("sha256").update(key).digest("hex").slice(0, 16);
}

export function getMasterKeyStatus(
  env: NodeJS.ProcessEnv = process.env,
): MasterKeyStatus {
  const key = parseMasterKey(env.AI_MASTER_KEY);

  if (key === null) {
    return { status: "MISSING" };
  }

  if (key === "INVALID") {
    return { status: "INVALID" };
  }

  return { status: "OK", keyId: keyIdFor(key) };
}

function requireMasterKey(env: NodeJS.ProcessEnv): Buffer {
  const key = parseMasterKey(env.AI_MASTER_KEY);

  if (key === null || key === "INVALID") {
    throw new Error("AI master key is not configured");
  }

  return key;
}

export function lastFourOf(secret: string): string {
  const characters = Array.from(secret);
  return characters.slice(-4).join("");
}

export function maskSecret(last4: string | null): string | null {
  return last4 === null ? null : `••••${last4}`;
}

export function encryptSecret(
  plaintext: string,
  env: NodeJS.ProcessEnv = process.env,
): EncryptedSecret {
  const key = requireMasterKey(env);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  cipher.setAAD(AAD);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);

  return {
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
    keyId: keyIdFor(key),
    last4: lastFourOf(plaintext),
  };
}

export function decryptSecret(
  secret: Pick<EncryptedSecret, "ciphertext" | "iv" | "authTag" | "keyId">,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const key = requireMasterKey(env);

  if (secret.keyId !== keyIdFor(key)) {
    throw new SecretDecryptionError("KEY_MISMATCH");
  }

  try {
    const decipher = createDecipheriv(
      ALGORITHM,
      key,
      Buffer.from(secret.iv, "base64"),
    );
    decipher.setAAD(AAD);
    decipher.setAuthTag(Buffer.from(secret.authTag, "base64"));

    return Buffer.concat([
      decipher.update(Buffer.from(secret.ciphertext, "base64")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new SecretDecryptionError("CORRUPT");
  }
}
