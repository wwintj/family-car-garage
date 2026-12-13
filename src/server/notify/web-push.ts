import {
  createCipheriv,
  createECDH,
  createHmac,
  createPrivateKey,
  randomBytes,
  sign,
  type KeyObject,
} from "node:crypto";

/**
 * Web Push without dependencies: RFC 8291 message encryption (aes128gcm,
 * RFC 8188) and RFC 8292 VAPID (ES256 JWT), with node:crypto only.
 */
export type PushSubscriptionKeys = {
  endpoint: string;
  /** Browser's P-256 public key, base64url (65 bytes uncompressed). */
  p256dh: string;
  /** Browser's auth secret, base64url (16 bytes). */
  auth: string;
};

export type VapidKeys = {
  /** base64url, 65-byte uncompressed P-256 point. */
  publicKey: string;
  /** base64url, 32-byte P-256 private scalar. */
  privateKey: string;
  /** mailto: or https: contact (RFC 8292). */
  subject: string;
};

export function base64url(buffer: Buffer): string {
  return buffer.toString("base64url");
}

export function fromBase64url(value: string): Buffer {
  return Buffer.from(value, "base64url");
}

function hkdf(salt: Buffer, ikm: Buffer, info: Buffer, length: number) {
  const prk = createHmac("sha256", salt).update(ikm).digest();
  return createHmac("sha256", prk)
    .update(Buffer.concat([info, Buffer.from([1])]))
    .digest()
    .subarray(0, length);
}

export function generateVapidKeys(): { publicKey: string; privateKey: string } {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return {
    publicKey: base64url(ecdh.getPublicKey()),
    privateKey: base64url(ecdh.getPrivateKey()),
  };
}

export function isValidSubscriptionKeys(keys: {
  p256dh: string;
  auth: string;
}): boolean {
  try {
    const publicKey = fromBase64url(keys.p256dh);
    const auth = fromBase64url(keys.auth);
    if (publicKey.length !== 65 || publicKey[0] !== 4 || auth.length !== 16) {
      return false;
    }
    // Throws when the point is not on the curve.
    const probe = createECDH("prime256v1");
    probe.generateKeys();
    probe.computeSecret(publicKey);
    return true;
  } catch {
    return false;
  }
}

/** RFC 8291 section 3/4: one record, aes128gcm, padding delimiter 0x02. */
export function encryptPushPayload(
  subscription: Pick<PushSubscriptionKeys, "p256dh" | "auth">,
  plaintext: Buffer,
  options: { salt?: Buffer; serverKeys?: ReturnType<typeof createECDH> } = {},
): Buffer {
  const uaPublic = fromBase64url(subscription.p256dh);
  const authSecret = fromBase64url(subscription.auth);
  const server = options.serverKeys ?? createECDH("prime256v1");
  if (!options.serverKeys) server.generateKeys();
  const asPublic = server.getPublicKey();
  const sharedSecret = server.computeSecret(uaPublic);
  const salt = options.salt ?? randomBytes(16);

  const keyInfo = Buffer.concat([
    Buffer.from("WebPush: info\0", "utf8"),
    uaPublic,
    asPublic,
  ]);
  const ikm = hkdf(authSecret, sharedSecret, keyInfo, 32);
  const cek = hkdf(salt, ikm, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
  const nonce = hkdf(salt, ikm, Buffer.from("Content-Encoding: nonce\0"), 12);

  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  const body = Buffer.concat([
    cipher.update(Buffer.concat([plaintext, Buffer.from([2])])),
    cipher.final(),
    cipher.getAuthTag(),
  ]);

  const recordSize = 4096;
  const header = Buffer.alloc(16 + 4 + 1);
  salt.copy(header, 0);
  header.writeUInt32BE(recordSize, 16);
  header.writeUInt8(asPublic.length, 20);
  return Buffer.concat([header, asPublic, body]);
}

function vapidPrivateKey(keys: VapidKeys): KeyObject {
  const publicKey = fromBase64url(keys.publicKey);
  return createPrivateKey({
    key: {
      kty: "EC",
      crv: "P-256",
      d: keys.privateKey,
      x: base64url(publicKey.subarray(1, 33)),
      y: base64url(publicKey.subarray(33, 65)),
    },
    format: "jwk",
  });
}

/** RFC 8292: `Authorization: vapid t=<jwt>, k=<public key>`. */
export function vapidAuthorization(
  endpoint: string,
  keys: VapidKeys,
  now: Date,
): string {
  const audience = new URL(endpoint).origin;
  const header = base64url(
    Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })),
  );
  const payload = base64url(
    Buffer.from(
      JSON.stringify({
        aud: audience,
        exp: Math.floor(now.getTime() / 1000) + 12 * 60 * 60,
        sub: keys.subject,
      }),
    ),
  );
  const signature = sign("sha256", Buffer.from(`${header}.${payload}`), {
    key: vapidPrivateKey(keys),
    dsaEncoding: "ieee-p1363",
  });
  return `vapid t=${header}.${payload}.${base64url(signature)}, k=${keys.publicKey}`;
}

/** Known push services only (SSRF: the endpoint comes from a browser). */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^android\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^[a-z0-9-]+\.push\.apple\.com$/,
  /^web\.push\.apple\.com$/,
  /^[a-z0-9-]+\.notify\.windows\.com$/,
];

export function isKnownPushHost(hostname: string): boolean {
  return PUSH_HOSTS.some((pattern) => pattern.test(hostname.toLowerCase()));
}

export function readVapidKeys(
  env: NodeJS.ProcessEnv = process.env,
): VapidKeys | null {
  const publicKey = env.WEB_PUSH_VAPID_PUBLIC_KEY?.trim();
  const privateKey = env.WEB_PUSH_VAPID_PRIVATE_KEY?.trim();
  const subject = env.WEB_PUSH_SUBJECT?.trim();
  if (!publicKey || !privateKey || !subject) return null;
  if (!/^(mailto:|https:\/\/)/.test(subject)) return null;
  try {
    if (fromBase64url(publicKey).length !== 65) return null;
    if (fromBase64url(privateKey).length !== 32) return null;
    vapidPrivateKey({ publicKey, privateKey, subject });
    return { publicKey, privateKey, subject };
  } catch {
    return null;
  }
}
