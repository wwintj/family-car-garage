/**
 * M13 (R2): MySQL 8 accounts using caching_sha2_password need the server's
 * RSA public key for a full authentication over a non-TLS connection, which
 * happens after every MySQL restart (the server's auth cache is empty).
 * Without it the driver fails and requests hang until the pool times out.
 *
 * Two opt-in fixes, default off (behaviour unchanged):
 * - DB_RSA_PUBLIC_KEY_PATH: a local copy of the server's public key (safe).
 * - DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true: ask the server for the key; only
 *   allowed for a loopback database host, where no one can intercept it.
 */
export type DatabaseAuthSettings = {
  host: string;
  rsaPublicKeyPath?: string;
  allowPublicKeyRetrieval: boolean;
};

export type DatabaseAuthOptions = {
  cachingRsaPublicKey?: string;
  allowPublicKeyRetrieval?: boolean;
};

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "::1", "[::1]", "localhost"]);

export function isLoopbackDatabaseHost(host: string): boolean {
  return LOOPBACK_HOSTS.has(host.trim().toLowerCase());
}

export function databaseAuthOptions(
  settings: DatabaseAuthSettings,
): DatabaseAuthOptions {
  const path = settings.rsaPublicKeyPath?.trim();
  if (path) {
    if (!path.startsWith("/") || path.includes("-----BEGIN")) {
      throw new Error("DB_RSA_PUBLIC_KEY_PATH must be an absolute file path");
    }
    return { cachingRsaPublicKey: path };
  }
  if (settings.allowPublicKeyRetrieval) {
    if (!isLoopbackDatabaseHost(settings.host)) {
      throw new Error(
        "DB_ALLOW_PUBLIC_KEY_RETRIEVAL is only allowed for a loopback database host; use DB_RSA_PUBLIC_KEY_PATH",
      );
    }
    return { allowPublicKeyRetrieval: true };
  }
  return {};
}
