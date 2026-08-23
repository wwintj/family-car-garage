import "server-only";

import {
  randomBytes,
  scrypt as nodeScrypt,
  timingSafeEqual,
} from "node:crypto";

import {
  credentialPasswordSchema,
  passwordSchema,
} from "@/server/auth/validation";

const FORMAT_NAME = "scrypt";
const FORMAT_VERSION = 1;
const COST = 16_384;
const BLOCK_SIZE = 8;
const PARALLELIZATION = 1;
const KEY_LENGTH = 64;
const SALT_BYTES = 16;
const MAX_MEMORY = 64 * 1024 * 1024;
const MAX_PASSWORD_HASH_LENGTH = 512;
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;

type PasswordHashParts = {
  cost: number;
  blockSize: number;
  parallelization: number;
  keyLength: number;
  salt: Buffer;
  derivedKey: Buffer;
};

async function deriveKey(
  password: string,
  salt: Buffer,
  parts: Pick<
    PasswordHashParts,
    "cost" | "blockSize" | "parallelization" | "keyLength"
  >,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    nodeScrypt(
      password,
      salt,
      parts.keyLength,
      {
        N: parts.cost,
        r: parts.blockSize,
        p: parts.parallelization,
        maxmem: MAX_MEMORY,
      },
      (error, derivedKey) => {
        if (error) {
          reject(error);
          return;
        }

        resolve(derivedKey);
      },
    );
  });
}

function parsePasswordHash(value: string): PasswordHashParts | null {
  if (value.length > MAX_PASSWORD_HASH_LENGTH) {
    return null;
  }

  const segments = value.split("$");

  if (
    segments.length !== 9 ||
    segments[0] !== FORMAT_NAME ||
    segments[1] !== `v=${FORMAT_VERSION}` ||
    segments[2] !== `N=${COST}` ||
    segments[3] !== `r=${BLOCK_SIZE}` ||
    segments[4] !== `p=${PARALLELIZATION}` ||
    segments[5] !== `dk=${KEY_LENGTH}` ||
    !segments[6]?.startsWith("salt=") ||
    !segments[7]?.startsWith("hash=") ||
    segments[8] !== ""
  ) {
    return null;
  }

  try {
    const encodedSalt = segments[6].slice(5);
    const encodedDerivedKey = segments[7].slice(5);

    if (
      !BASE64URL_PATTERN.test(encodedSalt) ||
      !BASE64URL_PATTERN.test(encodedDerivedKey)
    ) {
      return null;
    }

    const salt = Buffer.from(encodedSalt, "base64url");
    const derivedKey = Buffer.from(encodedDerivedKey, "base64url");

    if (
      salt.length !== SALT_BYTES ||
      derivedKey.length !== KEY_LENGTH ||
      salt.toString("base64url") !== encodedSalt ||
      derivedKey.toString("base64url") !== encodedDerivedKey
    ) {
      return null;
    }

    return {
      cost: COST,
      blockSize: BLOCK_SIZE,
      parallelization: PARALLELIZATION,
      keyLength: KEY_LENGTH,
      salt,
      derivedKey,
    };
  } catch {
    return null;
  }
}

export async function hashPassword(input: string): Promise<string> {
  const password = passwordSchema.parse(input);
  const salt = randomBytes(SALT_BYTES);
  const derivedKey = await deriveKey(password, salt, {
    cost: COST,
    blockSize: BLOCK_SIZE,
    parallelization: PARALLELIZATION,
    keyLength: KEY_LENGTH,
  });

  return [
    FORMAT_NAME,
    `v=${FORMAT_VERSION}`,
    `N=${COST}`,
    `r=${BLOCK_SIZE}`,
    `p=${PARALLELIZATION}`,
    `dk=${KEY_LENGTH}`,
    `salt=${salt.toString("base64url")}`,
    `hash=${derivedKey.toString("base64url")}`,
    "",
  ].join("$");
}

export async function verifyPassword(
  input: string,
  storedHash: string,
): Promise<boolean> {
  const parsedPassword = credentialPasswordSchema.safeParse(input);
  const parts = parsePasswordHash(storedHash);

  if (!parsedPassword.success || !parts) {
    return false;
  }

  try {
    const actualKey = await deriveKey(parsedPassword.data, parts.salt, parts);

    if (actualKey.length !== parts.derivedKey.length) {
      return false;
    }

    return timingSafeEqual(actualKey, parts.derivedKey);
  } catch {
    return false;
  }
}

export async function isPasswordReused(
  input: string,
  storedHash: string,
): Promise<boolean> {
  return verifyPassword(input, storedHash);
}

export const DUMMY_PASSWORD_HASH = [
  FORMAT_NAME,
  `v=${FORMAT_VERSION}`,
  `N=${COST}`,
  `r=${BLOCK_SIZE}`,
  `p=${PARALLELIZATION}`,
  `dk=${KEY_LENGTH}`,
  `salt=${Buffer.alloc(SALT_BYTES, 1).toString("base64url")}`,
  `hash=${Buffer.alloc(KEY_LENGTH, 2).toString("base64url")}`,
  "",
].join("$");
