import {
  createDecipheriv,
  createECDH,
  createHash,
  createHmac,
  createPublicKey,
  verify,
} from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  EXPIRY_REMINDER_DAYS,
  expectedExpiryReminders,
  expiryIsDue,
  expiryMessage,
} from "@/lib/expiry-reminders";
import { buildIcs, escapeIcsText, foldIcsLine } from "@/lib/ics";
import { planReminderSync } from "@/lib/maintenance-reminders";
import { mapProviderFromEnv, mapSearchUrl } from "@/lib/map-links";
import {
  MAX_ATTEMPTS,
  nextAttemptDelay,
  outgoingMessage,
} from "@/lib/notify-types";
import { parseShopShare } from "@/lib/shop-link";
import { OutboundError } from "@/server/ai/outbound-policy";
import type { SecureHttpRequest } from "@/server/ai/secure-http";
import {
  decryptTarget,
  encryptTarget,
  isNotifyKeyAvailable,
  NotifyKeyError,
} from "@/server/notify/notify-crypto";
import {
  ChannelTargetError,
  checkTarget,
  sendToTarget,
  targetHint,
  validateTargetUrl,
  type ChannelTarget,
} from "@/server/notify/notify-targets";
import {
  createChannelSchema,
  updateChannelSchema,
} from "@/server/notify/notify-validation";
import {
  encryptPushPayload,
  fromBase64url,
  generateVapidKeys,
  isKnownPushHost,
  isValidSubscriptionKeys,
  readVapidKeys,
  vapidAuthorization,
} from "@/server/notify/web-push";

/**
 * M12 units: expiry reminders, notification channels (crypto, targets,
 * transports, Web Push), ICS, shop share text, map links, and structure
 * (PWA cache rules, logout, routes, migration). Synthetic data only; no
 * network: transports are fakes.
 */
const readSource = (file: string) =>
  readFileSync(path.resolve(process.cwd(), file), "utf8");

const KEY = Buffer.alloc(32, 7).toString("base64");
const ENV = {
  NOTIFY_MASTER_KEY: KEY,
  APP_URL: "https://garage.example.test",
} as unknown as NodeJS.ProcessEnv;
const NOW = new Date("2026-12-13T02:00:00.000Z");

const M11_MIGRATION_SHA256 =
  "67a7254b593646000183d9101badf5389c9639a9fc392f1f541a25b8fd0b7cf9";

describe("M12 expiry reminders", () => {
  const term = {
    sourceKind: "WARRANTY" as const,
    sourceId: "wp1",
    title: "整车质保",
    endsOn: "2027-01-10",
    isVoided: false,
  };

  it("expects 30/7/0 day reminders keyed by the end date", () => {
    const items = expectedExpiryReminders(term, "2026-12-13");
    expect(EXPIRY_REMINDER_DAYS).toEqual([30, 7, 0]);
    expect(items.map((item) => item.scheduledOn)).toEqual([
      "2026-12-11",
      "2027-01-03",
      "2027-01-10",
    ]);
    expect(items[0]!.dedupeKey).toBe("expiry:WARRANTY:wp1:2027-01-10:30");
  });

  it("voided, dateless and long-expired terms stay quiet", () => {
    expect(
      expectedExpiryReminders({ ...term, isVoided: true }, "2026-12-13"),
    ).toEqual([]);
    expect(
      expectedExpiryReminders({ ...term, endsOn: null }, "2026-12-13"),
    ).toEqual([]);
    expect(expectedExpiryReminders(term, "2027-01-17")).toHaveLength(3);
    expect(expectedExpiryReminders(term, "2027-01-18")).toEqual([]);
  });

  it("a late run sends only the closest due threshold", () => {
    const expected = expectedExpiryReminders(term, "2027-01-05");
    const sync = planReminderSync({
      expected,
      stored: [],
      isDue: (item) => expiryIsDue(item, "2027-01-05"),
    });
    expect(sync.send).toEqual(["expiry:WARRANTY:wp1:2027-01-10:7"]);
    expect(sync.skip).toEqual(["expiry:WARRANTY:wp1:2027-01-10:30"]);
  });

  it("a corrected end date cancels pending reminders of the old date", () => {
    const corrected = expectedExpiryReminders(
      { ...term, endsOn: "2027-03-01" },
      "2026-12-13",
    );
    const sync = planReminderSync({
      expected: corrected,
      stored: [
        {
          id: "r1",
          dedupeKey: "expiry:WARRANTY:wp1:2027-01-10:30",
          status: "SENT",
        },
        {
          id: "r2",
          dedupeKey: "expiry:WARRANTY:wp1:2027-01-10:7",
          status: "PENDING",
        },
      ],
      isDue: (item) => expiryIsDue(item, "2026-12-13"),
    });
    expect(sync.cancel).toEqual(["r2"]);
    expect(sync.send).toEqual([]);
  });

  it("the message holds the vehicle name, title and date only", () => {
    const message = expiryMessage({
      vehicleName: "测试车 A",
      sourceKind: "PACKAGE",
      title: "保养套餐",
      endsOn: "2027-01-10",
      today: "2027-01-03",
    });
    expect(message.title).toBe("测试车 A：服务套餐「保养套餐」还有 7 天到期");
    expect(message.body).toBe("到期日期 2027-01-10");
  });
});

describe("M12 outgoing messages and retries", () => {
  it("sends a generic line unless details are switched on", () => {
    const generic = outgoingMessage({
      showDetails: false,
      title: "测试车：机油还有 7 天到期",
      body: "计划日期 2027-01-10",
      appUrl: "https://garage.example.test/",
    });
    expect(generic.title).toBe("家庭车库提醒");
    expect(JSON.stringify(generic)).not.toContain("测试车");
    expect(generic.url).toBe(
      "https://garage.example.test/dashboard/notifications",
    );
    const detailed = outgoingMessage({
      showDetails: true,
      title: "测试车：机油还有 7 天到期",
      body: "x".repeat(500),
      appUrl: "https://garage.example.test",
    });
    expect(detailed.title).toContain("测试车");
    expect(detailed.body).toHaveLength(300);
  });

  it("backs off 1m, 5m, 30m, 2h, 6h and then gives up", () => {
    expect([1, 2, 3, 4, 5].map(nextAttemptDelay)).toEqual([
      60_000, 300_000, 1_800_000, 7_200_000, 21_600_000,
    ]);
    expect(nextAttemptDelay(6)).toBeNull();
    expect(MAX_ATTEMPTS).toBe(6);
  });
});

describe("M12 channel secrets", () => {
  it("round-trips with the notify key and refuses another key", () => {
    const sealed = encryptTarget('{"kind":"WEBHOOK"}', ENV);
    expect(sealed.ciphertext).not.toContain("WEBHOOK");
    expect(decryptTarget(sealed, ENV)).toBe('{"kind":"WEBHOOK"}');
    const other = {
      NOTIFY_MASTER_KEY: Buffer.alloc(32, 9).toString("base64"),
    } as unknown as NodeJS.ProcessEnv;
    expect(() => decryptTarget(sealed, other)).toThrow(NotifyKeyError);
    expect(isNotifyKeyAvailable({} as NodeJS.ProcessEnv)).toBe(false);
    expect(
      isNotifyKeyAvailable({
        NOTIFY_MASTER_KEY: "short",
      } as unknown as NodeJS.ProcessEnv),
    ).toBe(false);
  });

  it("uses its own key, not the AI master key", () => {
    expect(
      isNotifyKeyAvailable({
        AI_MASTER_KEY: KEY,
      } as unknown as NodeJS.ProcessEnv),
    ).toBe(false);
    expect(readSource("src/server/notify/notify-crypto.ts")).toContain(
      "fcg-notify-channel:v1",
    );
  });
});

describe("M12 channel targets (SSRF and shapes)", () => {
  const code = (fn: () => unknown) => {
    try {
      fn();
      return null;
    } catch (error) {
      return error instanceof ChannelTargetError ? error.code : "OTHER";
    }
  };

  it("allows https public addresses and the server allowlist only", () => {
    expect(
      validateTargetUrl(
        "https://hooks.example.test/in",
        { allowQuery: false },
        ENV,
      ).allowPrivateNetwork,
    ).toBe(false);
    expect(
      code(() =>
        validateTargetUrl(
          "http://hooks.example.test/",
          { allowQuery: false },
          ENV,
        ),
      ),
    ).toBe("PROTOCOL_NOT_ALLOWED");
    expect(
      code(() =>
        validateTargetUrl("https://127.0.0.1/", { allowQuery: false }, ENV),
      ),
    ).toBe("ADDRESS_BLOCKED");
    expect(
      code(() =>
        validateTargetUrl(
          "https://169.254.169.254/",
          { allowQuery: false },
          ENV,
        ),
      ),
    ).toBe("ADDRESS_BLOCKED");
    expect(
      code(() =>
        validateTargetUrl("https://10.0.0.5/", { allowQuery: false }, ENV),
      ),
    ).toBe("ADDRESS_BLOCKED");
    expect(
      code(() =>
        validateTargetUrl(
          "https://u:p@hooks.example.test/",
          { allowQuery: false },
          ENV,
        ),
      ),
    ).toBe("CREDENTIALS_IN_URL");
    expect(
      code(() =>
        validateTargetUrl(
          "https://hooks.example.test/?a=1",
          { allowQuery: false },
          ENV,
        ),
      ),
    ).toBe("INVALID_URL");
    expect(
      code(() =>
        validateTargetUrl("file:///etc/passwd", { allowQuery: false }, ENV),
      ),
    ).toBe("PROTOCOL_NOT_ALLOWED");
    const local = {
      ...ENV,
      NOTIFY_LOCAL_ENDPOINT_ALLOWLIST: "127.0.0.1:3197",
    } as unknown as NodeJS.ProcessEnv;
    expect(
      validateTargetUrl(
        "http://127.0.0.1:3197/bark",
        { allowQuery: false },
        local,
      ).allowPrivateNetwork,
    ).toBe(true);
    expect(
      code(() =>
        validateTargetUrl(
          "http://127.0.0.1:3198/",
          { allowQuery: false },
          local,
        ),
      ),
    ).toBe("PROTOCOL_NOT_ALLOWED");
  });

  it("checks each kind's shape", () => {
    expect(
      code(() =>
        checkTarget(
          {
            kind: "BARK",
            serverUrl: "https://api.day.app",
            deviceKey: "abcDEF123456",
          },
          ENV,
        ),
      ),
    ).toBeNull();
    expect(
      code(() =>
        checkTarget(
          {
            kind: "BARK",
            serverUrl: "https://api.day.app",
            deviceKey: "bad key/../",
          },
          ENV,
        ),
      ),
    ).toBe("INVALID_DEVICE_KEY");
    expect(
      code(() =>
        checkTarget(
          {
            kind: "WECOM_BOT",
            url: "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=12345678-aaaa-bbbb",
          },
          ENV,
        ),
      ),
    ).toBeNull();
    expect(
      code(() =>
        checkTarget(
          {
            kind: "WECOM_BOT",
            url: "https://evil.example.test/cgi-bin/webhook/send?key=12345678",
          },
          ENV,
        ),
      ),
    ).toBe("INVALID_WECOM_URL");
    const ua = createECDH("prime256v1");
    ua.generateKeys();
    const push = {
      kind: "WEB_PUSH" as const,
      endpoint: "https://fcm.googleapis.com/fcm/send/abc",
      p256dh: ua.getPublicKey().toString("base64url"),
      auth: Buffer.alloc(16, 1).toString("base64url"),
    };
    expect(code(() => checkTarget(push, ENV))).toBeNull();
    expect(
      code(() =>
        checkTarget({ ...push, endpoint: "https://push.example.test/x" }, ENV),
      ),
    ).toBe("UNKNOWN_PUSH_SERVICE");
    expect(code(() => checkTarget({ ...push, p256dh: "AAAA" }, ENV))).toBe(
      "INVALID_SUBSCRIPTION",
    );
  });

  it("hints never contain the whole key or address", () => {
    expect(
      targetHint({
        kind: "BARK",
        serverUrl: "https://api.day.app",
        deviceKey: "SECRETdevice1234",
      }),
    ).toBe("api.day.app · 设备 ••••1234");
    const wecom = targetHint({
      kind: "WECOM_BOT",
      url: "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=topsecret-9876",
    });
    expect(wecom).not.toContain("topsecret");
    expect(
      targetHint({
        kind: "WEBHOOK",
        url: "https://hooks.example.test/private/path",
        secret: "whsec_x",
      }),
    ).toBe("hooks.example.test");
  });

  it("validates request bodies strictly", () => {
    expect(
      createChannelSchema.safeParse({
        kind: "WEBHOOK",
        label: "x",
        url: "https://a.test",
        secret: "mine",
      }).success,
    ).toBe(false);
    expect(
      createChannelSchema.safeParse({ kind: "SMS", label: "x" }).success,
    ).toBe(false);
    const parsed = createChannelSchema.parse({
      kind: "BARK",
      label: "手机",
      deviceKey: "abcDEF123456",
    });
    expect(parsed).toMatchObject({
      serverUrl: "https://api.day.app",
      showDetails: false,
    });
    expect(updateChannelSchema.safeParse({}).success).toBe(false);
    expect(updateChannelSchema.safeParse({ status: "ACTIVE" }).success).toBe(
      false,
    );
  });
});

describe("M12 transports (fake HTTP)", () => {
  const message = {
    title: "家庭车库提醒",
    body: "你有一条新的提醒",
    url: "https://garage.example.test/dashboard/notifications",
  };

  function capture(status: number, body = "{}") {
    const requests: SecureHttpRequest[] = [];
    return {
      requests,
      transport: async (request: SecureHttpRequest) => {
        requests.push(request);
        return { status, body };
      },
    };
  }

  it("Bark posts JSON to /push with the device key", async () => {
    const fake = capture(200, '{"code":200}');
    const result = await sendToTarget(
      {
        kind: "BARK",
        serverUrl: "https://api.day.app",
        deviceKey: "abcDEF123456",
      },
      message,
      "d1",
      { now: NOW, env: ENV, transport: fake.transport },
    );
    expect(result).toEqual({ ok: true });
    expect(fake.requests[0]!.path).toBe("/push");
    expect(JSON.parse(fake.requests[0]!.body!)).toMatchObject({
      device_key: "abcDEF123456",
      title: "家庭车库提醒",
    });
    expect(fake.requests[0]!.timeoutMs).toBeLessThanOrEqual(10_000);
  });

  it("WeCom treats errcode != 0 as a retryable rejection", async () => {
    const fake = capture(200, '{"errcode":93000}');
    const result = await sendToTarget(
      {
        kind: "WECOM_BOT",
        url: "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=12345678",
      },
      message,
      "d2",
      { now: NOW, env: ENV, transport: fake.transport },
    );
    expect(result).toEqual({ ok: false, code: "REJECTED", permanent: false });
    expect(fake.requests[0]!.endpoint.url.search).toBe("?key=12345678");
  });

  it("Webhook signs timestamp.body with HMAC-SHA256", async () => {
    const fake = capture(204);
    const target: ChannelTarget = {
      kind: "WEBHOOK",
      url: "https://hooks.example.test/in",
      secret: "whsec_test",
    };
    expect(
      await sendToTarget(target, message, "d3", {
        now: NOW,
        env: ENV,
        transport: fake.transport,
      }),
    ).toEqual({ ok: true });
    const request = fake.requests[0]!;
    const expected = createHmac("sha256", "whsec_test")
      .update(`${request.headers["x-fcg-timestamp"]}.${request.body}`)
      .digest("hex");
    expect(request.headers["x-fcg-signature"]).toBe(`sha256=${expected}`);
    expect(request.headers["x-fcg-delivery"]).toBe("d3");
  });

  it("maps statuses and outbound errors to codes", async () => {
    const target: ChannelTarget = {
      kind: "WEBHOOK",
      url: "https://hooks.example.test/in",
      secret: "s",
    };
    expect(
      await sendToTarget(target, message, "d", {
        now: NOW,
        env: ENV,
        transport: capture(500).transport,
      }),
    ).toEqual({ ok: false, code: "HTTP_ERROR", permanent: false });
    expect(
      await sendToTarget(target, message, "d", {
        now: NOW,
        env: ENV,
        transport: capture(410).transport,
      }),
    ).toEqual({ ok: false, code: "GONE", permanent: true });
    const blocked = async () => {
      throw new OutboundError("ADDRESS_BLOCKED");
    };
    expect(
      await sendToTarget(target, message, "d", {
        now: NOW,
        env: ENV,
        transport: blocked,
      }),
    ).toEqual({ ok: false, code: "ADDRESS_BLOCKED", permanent: true });
    const timeout = async () => {
      throw new OutboundError("TIMEOUT");
    };
    expect(
      await sendToTarget(target, message, "d", {
        now: NOW,
        env: ENV,
        transport: timeout,
      }),
    ).toEqual({ ok: false, code: "TIMEOUT", permanent: false });
  });
});

describe("M12 Web Push (RFC 8291 / 8292)", () => {
  it("encrypts so the browser can decrypt (aes128gcm)", () => {
    const ua = createECDH("prime256v1");
    ua.generateKeys();
    const auth = Buffer.alloc(16, 3);
    const body = encryptPushPayload(
      {
        p256dh: ua.getPublicKey().toString("base64url"),
        auth: auth.toString("base64url"),
      },
      Buffer.from('{"title":"测试"}'),
    );

    // Receiver side, per RFC 8291 section 3.4 / RFC 8188.
    const salt = body.subarray(0, 16);
    expect(body.readUInt32BE(16)).toBe(4096);
    const idLength = body[20]!;
    const asPublic = body.subarray(21, 21 + idLength);
    const ciphertext = body.subarray(21 + idLength);
    const hkdf = (s: Buffer, ikm: Buffer, info: Buffer, length: number) => {
      const prk = createHmac("sha256", s).update(ikm).digest();
      return createHmac("sha256", prk)
        .update(Buffer.concat([info, Buffer.from([1])]))
        .digest()
        .subarray(0, length);
    };
    const shared = ua.computeSecret(asPublic);
    const ikm = hkdf(
      auth,
      shared,
      Buffer.concat([
        Buffer.from("WebPush: info\0"),
        ua.getPublicKey(),
        asPublic,
      ]),
      32,
    );
    const cek = hkdf(
      salt,
      ikm,
      Buffer.from("Content-Encoding: aes128gcm\0"),
      16,
    );
    const nonce = hkdf(salt, ikm, Buffer.from("Content-Encoding: nonce\0"), 12);
    const decipher = createDecipheriv("aes-128-gcm", cek, nonce);
    decipher.setAuthTag(ciphertext.subarray(-16));
    const plain = Buffer.concat([
      decipher.update(ciphertext.subarray(0, -16)),
      decipher.final(),
    ]);
    expect(plain.at(-1)).toBe(2);
    expect(plain.subarray(0, -1).toString()).toBe('{"title":"测试"}');
  });

  it("signs a VAPID JWT that verifies with the public key", () => {
    const keys = {
      ...generateVapidKeys(),
      subject: "mailto:admin@example.test",
    };
    const header = vapidAuthorization(
      "https://fcm.googleapis.com/fcm/send/abc",
      keys,
      NOW,
    );
    const match = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header)!;
    const payload = JSON.parse(Buffer.from(match[2]!, "base64url").toString());
    expect(payload).toMatchObject({
      aud: "https://fcm.googleapis.com",
      sub: "mailto:admin@example.test",
    });
    expect(payload.exp).toBe(Math.floor(NOW.getTime() / 1000) + 12 * 3600);
    const raw = fromBase64url(keys.publicKey);
    const publicKey = createPublicKey({
      key: {
        kty: "EC",
        crv: "P-256",
        x: raw.subarray(1, 33).toString("base64url"),
        y: raw.subarray(33).toString("base64url"),
      },
      format: "jwk",
    });
    expect(
      verify(
        "sha256",
        Buffer.from(`${match[1]}.${match[2]}`),
        { key: publicKey, dsaEncoding: "ieee-p1363" },
        Buffer.from(match[3]!, "base64url"),
      ),
    ).toBe(true);
    expect(match[4]).toBe(keys.publicKey);
  });

  it("only known push services and valid keys are accepted", () => {
    expect(isKnownPushHost("fcm.googleapis.com")).toBe(true);
    expect(isKnownPushHost("web.push.apple.com")).toBe(true);
    expect(isKnownPushHost("updates.push.services.mozilla.com")).toBe(true);
    expect(isKnownPushHost("fcm.googleapis.com.evil.test")).toBe(false);
    expect(
      isValidSubscriptionKeys({
        p256dh: Buffer.alloc(65, 4).toString("base64url"),
        auth: Buffer.alloc(16).toString("base64url"),
      }),
    ).toBe(false);
    expect(readVapidKeys({} as NodeJS.ProcessEnv)).toBeNull();
    const keys = generateVapidKeys();
    expect(
      readVapidKeys({
        WEB_PUSH_VAPID_PUBLIC_KEY: keys.publicKey,
        WEB_PUSH_VAPID_PRIVATE_KEY: keys.privateKey,
        WEB_PUSH_SUBJECT: "mailto:a@example.test",
      } as unknown as NodeJS.ProcessEnv),
    ).not.toBeNull();
    expect(
      readVapidKeys({
        WEB_PUSH_VAPID_PUBLIC_KEY: keys.publicKey,
        WEB_PUSH_VAPID_PRIVATE_KEY: keys.privateKey,
        WEB_PUSH_SUBJECT: "nobody",
      } as unknown as NodeJS.ProcessEnv),
    ).toBeNull();
  });

  it("push sends the encrypted body with VAPID headers", async () => {
    const keys = generateVapidKeys();
    const env = {
      ...ENV,
      WEB_PUSH_VAPID_PUBLIC_KEY: keys.publicKey,
      WEB_PUSH_VAPID_PRIVATE_KEY: keys.privateKey,
      WEB_PUSH_SUBJECT: "mailto:a@example.test",
    } as unknown as NodeJS.ProcessEnv;
    const ua = createECDH("prime256v1");
    ua.generateKeys();
    const requests: SecureHttpRequest[] = [];
    const result = await sendToTarget(
      {
        kind: "WEB_PUSH",
        endpoint: "https://fcm.googleapis.com/fcm/send/abc",
        p256dh: ua.getPublicKey().toString("base64url"),
        auth: Buffer.alloc(16, 5).toString("base64url"),
      },
      { title: "t", body: "b", url: "https://garage.example.test/x" },
      "d9",
      {
        now: NOW,
        env,
        transport: async (request) => {
          requests.push(request);
          return { status: 201, body: "" };
        },
      },
    );
    expect(result).toEqual({ ok: true });
    expect(requests[0]!.headers["content-encoding"]).toBe("aes128gcm");
    expect(requests[0]!.headers.authorization).toMatch(/^vapid t=/);
    expect(Buffer.isBuffer(requests[0]!.binaryBody)).toBe(true);
    expect(requests[0]!.body).toBeUndefined();
  });
});

describe("M12 ICS", () => {
  it("escapes text, folds lines and uses CRLF with all-day dates", () => {
    expect(escapeIcsText("a,b;c\\d\ne")).toBe("a\\,b\\;c\\\\d\\ne");
    const long = `SUMMARY:${"保养".repeat(60)}`;
    const folded = foldIcsLine(long);
    for (const line of folded.split("\r\n")) {
      expect(Buffer.byteLength(line, "utf8")).toBeLessThanOrEqual(75);
    }
    expect(folded.replace(/\r\n /g, "")).toBe(long);
    const ics = buildIcs({
      calendarName: "家庭车库",
      events: [
        {
          uid: "plan-r1-2027-01-31@fcg",
          date: "2027-01-31",
          summary: "测试车：机油到期",
        },
      ],
      now: NOW,
    });
    expect(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(ics).toContain("DTSTART;VALUE=DATE:20270131\r\n");
    expect(ics).toContain("DTEND;VALUE=DATE:20270201\r\n");
    expect(ics).toContain("DTSTAMP:20261213T020000Z\r\n");
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics.split("\r\n").every((line) => !line.includes("\n"))).toBe(true);
  });
});

describe("M12 shop share text (local only)", () => {
  it("recognises platforms and strips tracking parameters", () => {
    const taobao = parseShopShare(
      "【淘宝】https://item.taobao.com/item.htm?id=123456789&spm=a1z&ali_trackid=xyz 「机油滤清器 原厂」",
    );
    expect(taobao).toMatchObject({
      channel: "TAOBAO",
      productUrl: "https://item.taobao.com/item.htm?id=123456789",
      itemId: "123456789",
      title: "机油滤清器 原厂",
    });
    expect(
      parseShopShare("https://item.jd.com/100012345678.html?utm_source=x"),
    ).toMatchObject({
      channel: "JD",
      productUrl: "https://item.jd.com/100012345678.html",
      itemId: "100012345678",
    });
    expect(
      parseShopShare(
        "https://detail.tmall.com/item.htm?id=98765432&skuId=11111",
      ),
    ).toMatchObject({
      channel: "TMALL",
      productUrl: "https://detail.tmall.com/item.htm?id=98765432&skuId=11111",
    });
    expect(
      parseShopShare(
        "https://mobile.yangkeduo.com/goods.html?goods_id=55555555&refer=x",
      ).channel,
    ).toBe("PINDUODUO");
    expect(
      parseShopShare("https://detail.1688.com/offer/6543210987.html").itemId,
    ).toBe("6543210987");
    expect(
      parseShopShare("https://www.goofish.com/item?id=777777777").channel,
    ).toBe("XIANYU");
  });

  it("keeps share codes, warns on short links and unknown text", () => {
    const short = parseShopShare(
      "￥AbCdEf12345￥ https://m.tb.cn/h.abc?tk=1 复制打开手淘",
    );
    expect(short.shareCode).toBe("AbCdEf12345");
    expect(short.productUrl).toBe("https://m.tb.cn/h.abc");
    expect(short.warnings.join()).toContain("短链接");
    const unknown = parseShopShare("在路边汽配店买的");
    expect(unknown.channel).toBeNull();
    expect(unknown.warnings.join()).toContain("AI 草稿");
    expect(
      parseShopShare("https://user:pw@item.jd.com/1.html").productUrl,
    ).toBeNull();
  });

  it("never fetches anything", () => {
    const source = readSource("src/lib/shop-link.ts");
    expect(source).not.toMatch(/fetch\(|http\.|https\.|XMLHttpRequest/);
  });
});

describe("M12 map links", () => {
  it("builds keyless Amap search links, or none", () => {
    const url = mapSearchUrl("amap", "  上海 某某 充电站 ");
    expect(url).toMatch(/^https:\/\/uri\.amap\.com\/search\?/);
    expect(new URL(url!).searchParams.get("keyword")).toBe("上海 某某 充电站");
    expect(mapSearchUrl("none", "上海")).toBeNull();
    expect(mapSearchUrl("amap", "x")).toBeNull();
    expect(mapSearchUrl("amap", null)).toBeNull();
    expect(mapProviderFromEnv({ MAP_PROVIDER: "none" })).toBe("none");
    expect(mapProviderFromEnv({})).toBe("amap");
    const component = readSource("src/components/maps/map-links.tsx");
    expect(component).toContain('rel="noopener noreferrer nofollow"');
    expect(component).not.toMatch(/geolocation|AMAP_WEB_KEY|<script/);
  });
});

function listFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const full = path.join(directory, entry);
    return statSync(full).isDirectory() ? listFiles(full) : [full];
  });
}

describe("M12 PWA privacy", () => {
  // Code only: the header comment names what is never cached.
  const sw = readSource("public/sw.js")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

  it("the service worker only caches build files and the offline page", () => {
    expect(sw).toContain('url.pathname.startsWith("/_next/static/")');
    expect(sw.match(/cache\.put\(/g)).toHaveLength(1);
    expect(sw.match(/cache\.add\(/g)).toHaveLength(1);
    expect(sw).toContain('const OFFLINE_URL = "/offline.html"');
    expect(sw).not.toMatch(/\/api\/|attachments|\.ics|\/dashboard\/[a-z]+\//);
    expect(sw).not.toMatch(/cache\.addAll|caches\.match\(request\)/);
    // Old caches are dropped on activation.
    expect(sw).toContain("caches.delete(name)");
  });

  it("push clicks only open same-origin pages", () => {
    expect(sw).toContain("target.origin !== self.location.origin");
    expect(sw).toContain("data.url.startsWith(self.location.origin)");
  });

  it("logout clears push and caches before the session ends", () => {
    const button = readSource("src/components/logout-button.tsx");
    expect(button.indexOf("clearDeviceStateBeforeLogout()")).toBeGreaterThan(0);
    expect(button.indexOf("clearDeviceStateBeforeLogout()")).toBeLessThan(
      button.indexOf('fetch("/api/auth/logout"'),
    );
    const client = readSource("src/components/pwa/pwa-client.ts");
    expect(client).toContain("/api/notification-channels/push/revoke");
    expect(client).toContain("subscription.unsubscribe()");
    expect(client).toContain("caches.delete(name)");
    expect(readSource("src/app/api/auth/logout/route.ts")).toContain(
      '"Clear-Site-Data": \'"cache"\'',
    );
  });

  it("the worker is served uncached, the offline page holds no data", () => {
    const config = readSource("next.config.ts");
    expect(config).toContain('source: "/sw.js"');
    expect(config).toContain("no-cache, no-store, must-revalidate");
    const offline = readSource("public/offline.html");
    expect(offline).not.toMatch(/<script|fetch|localStorage/);
    const manifest = readSource("src/app/manifest.ts");
    expect(manifest).toContain('start_url: "/dashboard"');
  });

  it("the worker registers only on signed-in pages", () => {
    expect(readSource("src/app/dashboard/layout.tsx")).toContain(
      "<ServiceWorkerRegistrar />",
    );
    expect(readSource("src/app/layout.tsx")).not.toContain(
      "ServiceWorkerRegistrar",
    );
  });
});

describe("M12 structure and isolation", () => {
  it("channel routes use the shared wrapper; the job route is admin only", () => {
    for (const file of listFiles("src/app/api/notification-channels")) {
      expect(readSource(file), file).toContain("withNotifyRoute");
      expect(readSource(file), file).not.toMatch(/getPrismaClient|\$queryRaw/);
    }
    const job = readSource("src/app/api/admin/notification-jobs/route.ts");
    expect(job).toContain("adminOnly: true");
    expect(readSource("src/server/notify/notify-management.ts")).toContain(
      "lockNotifyActor(transaction, actor, { adminOnly: true })",
    );
    const ics = readSource("src/app/api/calendar/ics/route.ts");
    expect(ics).toContain("withKnowledgeRoute");
    expect(ics).toContain('"Cache-Control": "no-store"');
    expect(ics).toContain('action: "CALENDAR_EXPORTED"');
  });

  it("deliveries re-check user, channel and vehicle access at send time", () => {
    const delivery = readSource("src/server/notify/notify-delivery.ts");
    for (const reason of [
      "USER_INACTIVE",
      "CHANNEL_DISABLED",
      "CHANNEL_PAUSED",
      "ACCESS_REVOKED",
      "EXPIRED",
    ]) {
      expect(delivery).toContain(`"${reason}"`);
    }
    expect(delivery).toContain("prisma.vehicleAccess.findFirst");
    // A gone push endpoint is released so the browser can subscribe again.
    expect(delivery).toMatch(
      /disabledReason: "GONE",\s*\/\/[^\n]*\n\s*endpointHash: null/,
    );
    expect(delivery).toContain('where: { id: item.id, status: "PENDING" }');
    expect(delivery).not.toMatch(
      /console\.(log|error)\([^)]*(title|body|target)/,
    );
  });

  it("DTOs and audit never carry targets or message text", () => {
    const queries = readSource("src/server/notify/notify-queries.ts");
    const dto = queries.slice(
      queries.indexOf("export function toChannelDto"),
      queries.indexOf("const CHANNEL_SELECT"),
    );
    expect(dto).not.toMatch(/ciphertext|authTag|endpointHash|keyId/);
    const management = readSource("src/server/notify/notify-management.ts");
    for (const block of management.split("await audit(").slice(1)) {
      const call = block.slice(0, block.indexOf(");"));
      expect(call).not.toMatch(/url|deviceKey|secret|endpoint|title|body/i);
    }
  });

  it("the AI layer and core modules do not depend on M12", () => {
    for (const root of [
      "src/server/ai",
      "src/server/vehicles",
      "src/server/auth",
      "src/server/energy-records",
    ]) {
      for (const file of listFiles(root)) {
        expect(readSource(file), file).not.toMatch(/@\/server\/notify\//);
      }
    }
    expect(readSource("src/server/reminders/reminder-job.ts")).not.toMatch(
      /vin|licensePlate|notes/i,
    );
  });

  it("commands are registered and no dashboard loading.tsx exists", () => {
    const pkg = readSource("package.json");
    expect(pkg).toContain(
      '"notifications:deliver": "NODE_OPTIONS=--conditions=react-server tsx scripts/notifications-deliver.ts"',
    );
    expect(pkg).toContain(
      '"notifications:vapid": "tsx scripts/notifications-vapid.ts"',
    );
    expect(readSource("scripts/notifications-deliver.ts")).toContain(
      "runDeliveryJob(",
    );
    expect(
      existsSync("src/app/dashboard/notifications/channels/loading.tsx"),
    ).toBe(false);
    expect(existsSync("src/app/dashboard/loading.tsx")).toBe(false);
    expect(readSource(".env.example")).toMatch(/^NOTIFY_MASTER_KEY=$/m);
    expect(readSource(".env.example")).toMatch(
      /^WEB_PUSH_VAPID_PRIVATE_KEY=$/m,
    );
  });
});

describe("M12 schema and migration", () => {
  const migration = readSource(
    "prisma/migrations/20261220090000_notify_channels/migration.sql",
  );

  it("leaves the M11 migration untouched and appends one", () => {
    const content = readSource(
      "prisma/migrations/20261219090000_copilot/migration.sql",
    );
    expect(createHash("sha256").update(content).digest("hex")).toBe(
      M11_MIGRATION_SHA256,
    );
    const names = readdirSync("prisma/migrations").filter((name) =>
      /^\d/.test(name),
    );
    expect(names).toHaveLength(19);
    expect(names.at(-2)).toBe("20261220090000_notify_channels");
  });

  it("appends five audit actions after the existing 65", () => {
    const actions = /MODIFY `action` ENUM\(([^)]*)\)/
      .exec(migration)?.[1]
      ?.split(",")
      .map((item) => item.trim().replace(/'/g, ""));
    expect(actions).toHaveLength(70);
    expect(actions?.slice(-5)).toEqual([
      "NOTIFY_CHANNEL_CREATED",
      "NOTIFY_CHANNEL_UPDATED",
      "NOTIFY_CHANNEL_DISABLED",
      "NOTIFY_CHANNEL_TESTED",
      "CALENDAR_EXPORTED",
    ]);
  });

  it("creates InnoDB tables with checks and protective triggers", () => {
    expect(migration.match(/ENGINE=InnoDB/g)).toHaveLength(3);
    const triggers = [...migration.matchAll(/CREATE TRIGGER `(\w+)`/g)]
      .map((match) => match[1])
      .sort();
    expect(triggers).toEqual([
      "ExpiryReminder_guard_update",
      "ExpiryReminder_prevent_delete",
      "NotificationChannel_guard_insert",
      "NotificationChannel_guard_update",
      "NotificationChannel_prevent_delete",
      "NotificationDelivery_guard_insert",
      "NotificationDelivery_guard_update",
      "NotificationDelivery_prevent_delete",
      "Notification_guard_insert",
      "Notification_guard_update",
    ]);
    expect(migration).toContain("DROP TRIGGER `Notification_guard_update`;");
    expect(migration).toContain("OR NOT (NEW.`expiryId` <=> OLD.`expiryId`)");
    expect(migration).toContain("VALUES ('notification-delivery', NULL, NULL");
    for (const check of [
      "NotificationChannel_push_check",
      "NotificationDelivery_sent_check",
      "NotificationDelivery_sending_check",
      "ExpiryReminder_offset_check",
    ]) {
      expect(migration).toContain(check);
    }
  });

  it("adds schema lines without reformatting existing models", () => {
    const schema = readSource("prisma/schema.prisma");
    expect(schema).toContain(
      "  servicePacks   ServicePackage[]\n  expiryAlerts   ExpiryReminder[]\n  claims         WarrantyClaim[]\n",
    );
    expect(schema).toContain(
      "  reminderId String?             @db.VarChar(30)\n  expiryId   String?             @db.VarChar(30)\n",
    );
    expect(schema).toContain(
      "  @@unique([reminderId, userId])\n  @@unique([expiryId, userId])\n",
    );
  });
});
