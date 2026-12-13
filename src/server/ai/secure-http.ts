import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";

import {
  isAddressAllowed,
  OutboundError,
  type ValidatedEndpoint,
} from "./outbound-policy";

export const DEFAULT_MAX_RESPONSE_BYTES = 1024 * 1024;

export type ResolveAll = (hostname: string) => Promise<LookupAddress[]>;

export type SecureHttpRequest = {
  endpoint: ValidatedEndpoint;
  /** Path appended to the endpoint's base path, e.g. "/chat/completions". */
  path: string;
  method: "GET" | "POST";
  headers: Record<string, string>;
  body?: string;
  /** M12: binary body (Web Push); used instead of `body` when set. */
  binaryBody?: Buffer;
  timeoutMs: number;
  maxResponseBytes?: number;
  /** Injectable resolver for tests; defaults to the system resolver. */
  resolveAll?: ResolveAll;
};

export type SecureHttpResponse = {
  status: number;
  body: string;
};

export type HttpTransport = (
  request: SecureHttpRequest,
) => Promise<SecureHttpResponse>;

const systemResolveAll: ResolveAll = (hostname) =>
  new Promise((resolve, reject) => {
    dnsLookup(hostname, { all: true, verbatim: true }, (error, addresses) => {
      if (error) {
        reject(error);
      } else {
        resolve(addresses);
      }
    });
  });

type LookupCallback = (
  error: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number,
) => void;

/**
 * DNS lookup used for the actual connection. Every resolved address is
 * checked, so a name that resolves (or re-resolves) to a blocked address
 * cannot be reached (DNS rebinding).
 */
export function createGuardedLookup(
  allowPrivateNetwork: boolean,
  resolveAll: ResolveAll = systemResolveAll,
) {
  return (
    hostname: string,
    options: { all?: boolean } | number | undefined,
    callback: LookupCallback,
  ) => {
    const wantsAll = typeof options === "object" && options?.all === true;

    resolveAll(hostname).then(
      (addresses) => {
        if (addresses.length === 0) {
          callback(new OutboundError("DNS_FAILED"), "");
          return;
        }

        if (
          addresses.some(
            (entry) => !isAddressAllowed(entry.address, allowPrivateNetwork),
          )
        ) {
          callback(new OutboundError("ADDRESS_BLOCKED"), "");
          return;
        }

        if (wantsAll) {
          callback(null, addresses);
        } else {
          callback(null, addresses[0]!.address, addresses[0]!.family);
        }
      },
      () => callback(new OutboundError("DNS_FAILED"), ""),
    );
  };
}

function joinPath(base: URL, path: string): URL {
  const url = new URL(base.toString());
  url.pathname = `${base.pathname.replace(/\/+$/, "")}${path}`;
  return url;
}

export const secureHttpRequest: HttpTransport = (request) =>
  new Promise((resolve, reject) => {
    const { endpoint } = request;
    const url = joinPath(endpoint.url, request.path);
    const literal = url.hostname.replace(/^\[|\]$/g, "");

    // IP literals never go through lookup, so check them directly.
    if (
      isIP(literal) !== 0 &&
      !isAddressAllowed(literal, endpoint.allowPrivateNetwork)
    ) {
      reject(new OutboundError("ADDRESS_BLOCKED"));
      return;
    }

    const maxBytes = request.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
    const payload = request.binaryBody ?? request.body;
    const client = url.protocol === "https:" ? https : http;
    let settled = false;

    const fail = (error: OutboundError) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        outgoing.destroy();
        reject(error);
      }
    };

    const outgoing = client.request(
      url,
      {
        method: request.method,
        headers: {
          ...request.headers,
          ...(payload === undefined
            ? {}
            : { "content-length": String(Buffer.byteLength(payload)) }),
        },
        agent: false,
        lookup: createGuardedLookup(
          endpoint.allowPrivateNetwork,
          request.resolveAll,
        ) as unknown as typeof dnsLookup,
      },
      (response) => {
        const status = response.statusCode ?? 0;

        if (status >= 300 && status < 400) {
          response.resume();
          fail(new OutboundError("REDIRECT_BLOCKED"));
          return;
        }

        const declared = Number(response.headers["content-length"] ?? "NaN");

        if (Number.isFinite(declared) && declared > maxBytes) {
          response.resume();
          fail(new OutboundError("RESPONSE_TOO_LARGE"));
          return;
        }

        const chunks: Buffer[] = [];
        let size = 0;

        response.on("data", (chunk: Buffer) => {
          size += chunk.length;

          if (size > maxBytes) {
            fail(new OutboundError("RESPONSE_TOO_LARGE"));
            return;
          }

          chunks.push(chunk);
        });
        response.on("end", () => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve({
              status,
              body: Buffer.concat(chunks).toString("utf8"),
            });
          }
        });
        response.on("error", () => fail(new OutboundError("NETWORK_ERROR")));
      },
    );

    const timer = setTimeout(
      () => fail(new OutboundError("TIMEOUT")),
      request.timeoutMs,
    );

    outgoing.on("error", (error) => {
      fail(
        error instanceof OutboundError
          ? error
          : new OutboundError("NETWORK_ERROR"),
      );
    });

    if (payload !== undefined) {
      outgoing.write(payload);
    }

    outgoing.end();
  });
