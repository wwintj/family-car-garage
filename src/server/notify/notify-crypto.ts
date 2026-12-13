import "server-only";

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

/**
 * Channel targets (addresses, device keys, signing secrets, push
 * subscriptions) are encrypted with AES-256-GCM under NOTIFY_MASTER_KEY
 * (base64 of 32 bytes), separate from the AI key so each can be rotated on
 * its own. The key never reaches the database, the browser or logs.
 */
const ALGORITHM = "aes-256-gcm";
const AAD = Buffer.from("fcg-notify-channel:v1", "utf8");

export type EncryptedTarget = {
  ciphertext: string;
  iv: string;
  authTag: string;
  keyId: string;
};

export class NotifyKeyError extends Error {
  constructor(
    readonly code: "MISSING" | "INVALID" | "KEY_MISMATCH" | "CORRUPT",
  ) {
    super(code);
    this.name = "NotifyKeyError";
  }
}

function masterKey(env: NodeJS.ProcessEnv): Buffer {
  const value = env.NOTIFY_MASTER_KEY?.trim();
  if (!value) throw new NotifyKeyError("MISSING");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    throw new NotifyKeyError("INVALID");
  }
  const key = Buffer.from(value, "base64");
  if (key.length !== 32) throw new NotifyKeyError("INVALID");
  return key;
}

function keyIdFor(key: Buffer): string {
  return createHash("sha256").update(key).digest("hex").slice(0, 16);
}

export function isNotifyKeyAvailable(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  try {
    masterKey(env);
    return true;
  } catch {
    return false;
  }
}

export function encryptTarget(
  plaintext: string,
  env: NodeJS.ProcessEnv = process.env,
): EncryptedTarget {
  const key = masterKey(env);
  const iv = randomBytes(12);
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
  };
}

export function decryptTarget(
  secret: EncryptedTarget,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const key = masterKey(env);
  if (secret.keyId !== keyIdFor(key)) {
    throw new NotifyKeyError("KEY_MISMATCH");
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
    throw new NotifyKeyError("CORRUPT");
  }
}
