import "server-only";

import {
  decryptTarget,
  encryptTarget,
  type EncryptedTarget,
} from "./notify-crypto";
import type { ChannelTarget } from "./notify-targets";

/** Decrypts a stored channel target and checks its shape and kind. */
export function readChannelTarget(
  channel: EncryptedTarget & { kind: ChannelTarget["kind"] },
  env: NodeJS.ProcessEnv = process.env,
): ChannelTarget {
  const value: unknown = JSON.parse(decryptTarget(channel, env));
  if (
    !value ||
    typeof value !== "object" ||
    (value as { kind?: unknown }).kind !== channel.kind
  ) {
    throw new Error("Stored channel target does not match its kind");
  }
  return value as ChannelTarget;
}

export function sealChannelTarget(
  target: ChannelTarget,
  env: NodeJS.ProcessEnv = process.env,
): EncryptedTarget {
  return encryptTarget(JSON.stringify(target), env);
}
