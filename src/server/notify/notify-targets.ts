import "server-only";

import { createHash, createHmac, randomBytes } from "node:crypto";
import { isIP } from "node:net";

import {
  type NotifyChannelKindName,
  type OutgoingMessage,
} from "@/lib/notify-types";
import {
  isAddressAllowed,
  OutboundError,
  parseEndpointAllowlist,
  type ValidatedEndpoint,
} from "@/server/ai/outbound-policy";
import { secureHttpRequest, type HttpTransport } from "@/server/ai/secure-http";

import {
  encryptPushPayload,
  isKnownPushHost,
  isValidSubscriptionKeys,
  readVapidKeys,
  vapidAuthorization,
} from "./web-push";

/** Decrypted channel targets. Never returned to the browser or logged. */
export type ChannelTarget =
  | { kind: "BARK"; serverUrl: string; deviceKey: string }
  | { kind: "WECOM_BOT"; url: string }
  | { kind: "WEBHOOK"; url: string; secret: string }
  | { kind: "WEB_PUSH"; endpoint: string; p256dh: string; auth: string };

export class ChannelTargetError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "ChannelTargetError";
  }
}

function localAllowlist(env: NodeJS.ProcessEnv) {
  return parseEndpointAllowlist(env.NOTIFY_LOCAL_ENDPOINT_ALLOWLIST);
}

function endpointKey(url: URL): string {
  const port = url.port || (url.protocol === "https:" ? "443" : "80");
  return `${url.hostname.toLowerCase()}:${port}`;
}

/**
 * Same rules as the M3 AI endpoints: https and public addresses only, no
 * credentials or fragments; a self-hosted receiver must be listed in the
 * server's NOTIFY_LOCAL_ENDPOINT_ALLOWLIST. Addresses are checked again on
 * every connection (DNS rebinding).
 */
export function validateTargetUrl(
  value: string,
  options: { allowQuery: boolean },
  env: NodeJS.ProcessEnv = process.env,
): ValidatedEndpoint {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new ChannelTargetError("INVALID_URL");
  }
  if (url.username || url.password) {
    throw new ChannelTargetError("CREDENTIALS_IN_URL");
  }
  if (url.hash || (!options.allowQuery && url.search)) {
    throw new ChannelTargetError("INVALID_URL");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new ChannelTargetError("PROTOCOL_NOT_ALLOWED");
  }
  if (localAllowlist(env).has(endpointKey(url))) {
    return { url, allowPrivateNetwork: true };
  }
  if (url.protocol !== "https:") {
    throw new ChannelTargetError("PROTOCOL_NOT_ALLOWED");
  }
  const literal = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(literal) !== 0 && !isAddressAllowed(literal, false)) {
    throw new ChannelTargetError("ADDRESS_BLOCKED");
  }
  return { url, allowPrivateNetwork: false };
}

const WECOM_PATTERN =
  /^https:\/\/qyapi\.weixin\.qq\.com\/cgi-bin\/webhook\/send\?key=[A-Za-z0-9-]{8,64}$/;

/** Checks a target before it is stored. */
export function checkTarget(
  target: ChannelTarget,
  env: NodeJS.ProcessEnv = process.env,
): void {
  switch (target.kind) {
    case "BARK":
      if (!/^[A-Za-z0-9_-]{8,64}$/.test(target.deviceKey)) {
        throw new ChannelTargetError("INVALID_DEVICE_KEY");
      }
      validateTargetUrl(target.serverUrl, { allowQuery: false }, env);
      return;
    case "WECOM_BOT": {
      const url = target.url.trim();
      const local = (() => {
        try {
          return localAllowlist(env).has(endpointKey(new URL(url)));
        } catch {
          return false;
        }
      })();
      if (!local && !WECOM_PATTERN.test(url)) {
        throw new ChannelTargetError("INVALID_WECOM_URL");
      }
      validateTargetUrl(url, { allowQuery: true }, env);
      return;
    }
    case "WEBHOOK":
      validateTargetUrl(target.url, { allowQuery: false }, env);
      return;
    case "WEB_PUSH": {
      const endpoint = validateTargetUrl(
        target.endpoint,
        { allowQuery: true },
        env,
      );
      if (
        !endpoint.allowPrivateNetwork &&
        !isKnownPushHost(endpoint.url.hostname)
      ) {
        throw new ChannelTargetError("UNKNOWN_PUSH_SERVICE");
      }
      if (!isValidSubscriptionKeys(target)) {
        throw new ChannelTargetError("INVALID_SUBSCRIPTION");
      }
      return;
    }
  }
}

/** What the page may show: a host and the last characters, never the key. */
export function targetHint(target: ChannelTarget): string {
  const tail = (value: string) => `••••${value.slice(-4)}`;
  switch (target.kind) {
    case "BARK":
      return `${new URL(target.serverUrl).host} · 设备 ${tail(target.deviceKey)}`;
    case "WECOM_BOT":
      return `企业微信 · key ${tail(new URL(target.url).searchParams.get("key") ?? "")}`;
    case "WEBHOOK":
      return `${new URL(target.url).host}`;
    case "WEB_PUSH":
      return `${new URL(target.endpoint).host}`;
  }
}

export function pushEndpointHash(endpoint: string): string {
  return createHash("sha256").update(endpoint.trim()).digest("hex");
}

export function newWebhookSecret(): string {
  return `whsec_${randomBytes(24).toString("base64url")}`;
}

export type SendResult =
  { ok: true } | { ok: false; code: string; permanent: boolean };

const TIMEOUT_MS = 10_000;
const MAX_RESPONSE = 64 * 1024;

function outboundCode(error: unknown): SendResult {
  if (error instanceof OutboundError) {
    return {
      ok: false,
      code: error.code,
      permanent: error.code === "ADDRESS_BLOCKED",
    };
  }
  if (error instanceof ChannelTargetError) {
    return { ok: false, code: error.code, permanent: true };
  }
  return { ok: false, code: "NETWORK_ERROR", permanent: false };
}

function statusResult(status: number): SendResult {
  if (status >= 200 && status < 300) return { ok: true };
  if (status === 404 || status === 410) {
    return { ok: false, code: "GONE", permanent: true };
  }
  return { ok: false, code: "HTTP_ERROR", permanent: false };
}

function parseJson(body: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(body);
    return value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * Sends one message over one channel. `deliveryId` lets receivers drop
 * duplicates (delivery is at-least-once). Only an error code comes back:
 * response bodies are never stored or logged.
 */
export async function sendToTarget(
  target: ChannelTarget,
  message: OutgoingMessage,
  deliveryId: string,
  options: {
    now: Date;
    env?: NodeJS.ProcessEnv;
    transport?: HttpTransport;
  },
): Promise<SendResult> {
  const env = options.env ?? process.env;
  const transport = options.transport ?? secureHttpRequest;
  try {
    switch (target.kind) {
      case "BARK": {
        const endpoint = validateTargetUrl(
          target.serverUrl,
          { allowQuery: false },
          env,
        );
        const response = await transport({
          endpoint,
          path: "/push",
          method: "POST",
          headers: { "content-type": "application/json; charset=utf-8" },
          body: JSON.stringify({
            device_key: target.deviceKey,
            title: message.title,
            body: message.body,
            group: "家庭车库",
            url: message.url,
          }),
          timeoutMs: TIMEOUT_MS,
          maxResponseBytes: MAX_RESPONSE,
        });
        const result = statusResult(response.status);
        if (!result.ok) return result;
        const json = parseJson(response.body);
        return json && json.code !== undefined && json.code !== 200
          ? { ok: false, code: "REJECTED", permanent: false }
          : { ok: true };
      }
      case "WECOM_BOT": {
        const endpoint = validateTargetUrl(
          target.url,
          { allowQuery: true },
          env,
        );
        const response = await transport({
          endpoint,
          path: "",
          method: "POST",
          headers: { "content-type": "application/json; charset=utf-8" },
          body: JSON.stringify({
            msgtype: "text",
            text: {
              content: `${message.title}\n${message.body}\n${message.url}`,
            },
          }),
          timeoutMs: TIMEOUT_MS,
          maxResponseBytes: MAX_RESPONSE,
        });
        const result = statusResult(response.status);
        if (!result.ok) return result;
        const json = parseJson(response.body);
        return json && json.errcode !== 0
          ? { ok: false, code: "REJECTED", permanent: false }
          : { ok: true };
      }
      case "WEBHOOK": {
        const endpoint = validateTargetUrl(
          target.url,
          { allowQuery: false },
          env,
        );
        const timestamp = String(Math.floor(options.now.getTime() / 1000));
        const body = JSON.stringify({
          id: deliveryId,
          type: "fcg.notification",
          title: message.title,
          body: message.body,
          url: message.url,
          sentAt: options.now.toISOString(),
        });
        const signature = createHmac("sha256", target.secret)
          .update(`${timestamp}.${body}`)
          .digest("hex");
        const response = await transport({
          endpoint,
          path: "",
          method: "POST",
          headers: {
            "content-type": "application/json; charset=utf-8",
            "x-fcg-delivery": deliveryId,
            "x-fcg-timestamp": timestamp,
            "x-fcg-signature": `sha256=${signature}`,
          },
          body,
          timeoutMs: TIMEOUT_MS,
          maxResponseBytes: MAX_RESPONSE,
        });
        return statusResult(response.status);
      }
      case "WEB_PUSH": {
        const vapid = readVapidKeys(env);
        if (!vapid) {
          return { ok: false, code: "PUSH_UNCONFIGURED", permanent: false };
        }
        const endpoint = validateTargetUrl(
          target.endpoint,
          { allowQuery: true },
          env,
        );
        if (
          !endpoint.allowPrivateNetwork &&
          !isKnownPushHost(endpoint.url.hostname)
        ) {
          return { ok: false, code: "ADDRESS_BLOCKED", permanent: true };
        }
        const payload = encryptPushPayload(
          target,
          Buffer.from(
            JSON.stringify({
              title: message.title,
              body: message.body,
              url: message.url,
              tag: deliveryId,
            }),
            "utf8",
          ),
        );
        const response = await transport({
          endpoint,
          path: "",
          method: "POST",
          headers: {
            authorization: vapidAuthorization(
              target.endpoint,
              vapid,
              options.now,
            ),
            "content-encoding": "aes128gcm",
            "content-type": "application/octet-stream",
            ttl: String(24 * 60 * 60),
            urgency: "normal",
          },
          binaryBody: payload,
          timeoutMs: TIMEOUT_MS,
          maxResponseBytes: MAX_RESPONSE,
        });
        return statusResult(response.status);
      }
    }
  } catch (error) {
    return outboundCode(error);
  }
}

export function channelKindOf(target: ChannelTarget): NotifyChannelKindName {
  return target.kind;
}
