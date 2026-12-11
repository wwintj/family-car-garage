import { BlockList, isIP } from "node:net";

/**
 * Outbound address policy for AI provider requests (SSRF protection).
 *
 * - Public endpoints must use https and may only connect to public addresses.
 * - "Local endpoints" (for example a self-hosted model) must be listed in the
 *   server-side allowlist AI_LOCAL_ENDPOINT_ALLOWLIST; only then may they use
 *   http and private / loopback addresses.
 * - Cloud metadata addresses are always blocked, allowlisted or not.
 */
export type OutboundErrorCode =
  | "INVALID_URL"
  | "PROTOCOL_NOT_ALLOWED"
  | "CREDENTIALS_IN_URL"
  | "NOT_ALLOWLISTED"
  | "ADDRESS_BLOCKED"
  | "DNS_FAILED"
  | "REDIRECT_BLOCKED"
  | "TIMEOUT"
  | "RESPONSE_TOO_LARGE"
  | "NETWORK_ERROR";

export const OUTBOUND_ERROR_MESSAGES: Record<OutboundErrorCode, string> = {
  INVALID_URL: "地址格式不正确",
  PROTOCOL_NOT_ALLOWED: "只允许 https 地址（本地端点除外）",
  CREDENTIALS_IN_URL: "地址中不能包含用户名或密码",
  NOT_ALLOWLISTED: "本地端点不在服务器允许列表中",
  ADDRESS_BLOCKED: "地址指向内网、回环或云元数据等受保护网段，已拦截",
  DNS_FAILED: "无法解析域名",
  REDIRECT_BLOCKED: "服务端返回了重定向，出于安全原因不跟随",
  TIMEOUT: "请求超时",
  RESPONSE_TOO_LARGE: "响应过大，已中止",
  NETWORK_ERROR: "网络连接失败",
};

export class OutboundError extends Error {
  readonly code: OutboundErrorCode;

  constructor(code: OutboundErrorCode) {
    super(OUTBOUND_ERROR_MESSAGES[code]);
    this.name = "OutboundError";
    this.code = code;
  }
}

function buildBlockList(
  ranges: Array<[string, number, "ipv4" | "ipv6"]>,
  addresses: Array<[string, "ipv4" | "ipv6"]> = [],
) {
  const list = new BlockList();

  for (const [network, prefix, type] of ranges) {
    list.addSubnet(network, prefix, type);
  }

  for (const [address, type] of addresses) {
    list.addAddress(address, type);
  }

  return list;
}

/** Never reachable, even for allowlisted local endpoints. */
const ALWAYS_BLOCKED = buildBlockList(
  [
    ["0.0.0.0", 8, "ipv4"],
    ["224.0.0.0", 4, "ipv4"],
    ["240.0.0.0", 4, "ipv4"],
    ["ff00::", 8, "ipv6"],
  ],
  [
    ["169.254.169.254", "ipv4"],
    ["169.254.170.2", "ipv4"],
    ["100.100.100.200", "ipv4"],
    ["fd00:ec2::254", "ipv6"],
    ["::", "ipv6"],
  ],
);

/** Not public: blocked unless the endpoint is an allowlisted local one. */
const NON_PUBLIC = buildBlockList([
  ["10.0.0.0", 8, "ipv4"],
  ["100.64.0.0", 10, "ipv4"],
  ["127.0.0.0", 8, "ipv4"],
  ["169.254.0.0", 16, "ipv4"],
  ["172.16.0.0", 12, "ipv4"],
  ["192.0.0.0", 24, "ipv4"],
  ["192.0.2.0", 24, "ipv4"],
  ["192.88.99.0", 24, "ipv4"],
  ["192.168.0.0", 16, "ipv4"],
  ["198.18.0.0", 15, "ipv4"],
  ["198.51.100.0", 24, "ipv4"],
  ["203.0.113.0", 24, "ipv4"],
  ["255.255.255.255", 32, "ipv4"],
  ["::1", 128, "ipv6"],
  ["100::", 64, "ipv6"],
  ["2001:db8::", 32, "ipv6"],
  ["2002::", 16, "ipv6"],
  ["fc00::", 7, "ipv6"],
  ["fe80::", 10, "ipv6"],
  ["fec0::", 10, "ipv6"],
]);

function expandIpv6(address: string): number[] | null {
  let value = address.toLowerCase();
  const zoneIndex = value.indexOf("%");

  if (zoneIndex >= 0) {
    value = value.slice(0, zoneIndex);
  }

  // Trailing dotted IPv4 (::ffff:1.2.3.4) becomes two hextets.
  const dotted = value.match(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/);

  if (dotted) {
    const octets = dotted.slice(1).map(Number);
    value =
      value.slice(0, dotted.index) +
      `${((octets[0]! << 8) | octets[1]!).toString(16)}:${(
        (octets[2]! << 8) |
        octets[3]!
      ).toString(16)}`;
  }

  const [head, tail] = value.split("::");
  const headParts = head ? head.split(":") : [];
  const tailParts = tail ? tail.split(":") : [];
  const missing = value.includes("::")
    ? 8 - headParts.length - tailParts.length
    : 0;
  const parts = [...headParts, ...Array(missing).fill("0"), ...tailParts];

  if (parts.length !== 8) {
    return null;
  }

  return parts.map((part) => Number.parseInt(part || "0", 16));
}

/** IPv4 embedded in IPv4-mapped (::ffff:0:0/96) or NAT64 (64:ff9b::/96). */
function embeddedIpv4(address: string): string | null {
  const parts = expandIpv6(address);

  if (!parts) {
    return null;
  }

  const isMapped =
    parts.slice(0, 5).every((part) => part === 0) && parts[5] === 0xffff;
  const isCompatible =
    parts.slice(0, 6).every((part) => part === 0) &&
    (parts[6] !== 0 || parts[7]! > 1);
  const isNat64 =
    parts[0] === 0x64 &&
    parts[1] === 0xff9b &&
    parts.slice(2, 6).every((part) => part === 0);

  if (!isMapped && !isCompatible && !isNat64) {
    return null;
  }

  const high = parts[6]!;
  const low = parts[7]!;
  return `${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`;
}

export function isAddressAllowed(
  address: string,
  allowPrivateNetwork: boolean,
): boolean {
  const family = isIP(address);

  if (family === 0) {
    return false;
  }

  if (family === 6) {
    const embedded = embeddedIpv4(address);

    if (embedded) {
      return isAddressAllowed(embedded, allowPrivateNetwork);
    }
  }

  const type = family === 4 ? "ipv4" : "ipv6";

  if (ALWAYS_BLOCKED.check(address, type)) {
    return false;
  }

  return allowPrivateNetwork || !NON_PUBLIC.check(address, type);
}

export function parseEndpointAllowlist(value: string | undefined): Set<string> {
  const entries = new Set<string>();

  for (const raw of (value ?? "").split(",")) {
    const entry = raw.trim().toLowerCase();

    if (entry) {
      entries.add(entry);
    }
  }

  return entries;
}

function endpointKey(url: URL): string {
  const port = url.port || (url.protocol === "https:" ? "443" : "80");
  return `${url.hostname.toLowerCase()}:${port}`;
}

export type ValidatedEndpoint = {
  url: URL;
  allowPrivateNetwork: boolean;
};

/** Static checks on a configured base URL; addresses are checked on connect. */
export function validateEndpointUrl(
  value: string,
  options: { isLocalEndpoint: boolean; allowlist: ReadonlySet<string> },
): ValidatedEndpoint {
  let url: URL;

  try {
    url = new URL(value);
  } catch {
    throw new OutboundError("INVALID_URL");
  }

  if (url.username || url.password) {
    throw new OutboundError("CREDENTIALS_IN_URL");
  }

  if (url.search || url.hash) {
    throw new OutboundError("INVALID_URL");
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new OutboundError("PROTOCOL_NOT_ALLOWED");
  }

  if (options.isLocalEndpoint) {
    if (!options.allowlist.has(endpointKey(url))) {
      throw new OutboundError("NOT_ALLOWLISTED");
    }

    return { url, allowPrivateNetwork: true };
  }

  if (url.protocol !== "https:") {
    throw new OutboundError("PROTOCOL_NOT_ALLOWED");
  }

  const literal = url.hostname.replace(/^\[|\]$/g, "");

  if (isIP(literal) !== 0 && !isAddressAllowed(literal, false)) {
    throw new OutboundError("ADDRESS_BLOCKED");
  }

  return { url, allowPrivateNetwork: false };
}

export function getEndpointAllowlist(
  env: NodeJS.ProcessEnv = process.env,
): Set<string> {
  return parseEndpointAllowlist(env.AI_LOCAL_ENDPOINT_ALLOWLIST);
}
