"use client";

/**
 * M12 PWA helpers (browser only). The service worker caches build files and
 * the offline page only; see public/sw.js.
 */
export const SERVICE_WORKER_URL = "/sw.js";

export function pwaSupported(): boolean {
  return typeof window !== "undefined" && "serviceWorker" in navigator;
}

export function pushSupported(): boolean {
  return pwaSupported() && "PushManager" in window && "Notification" in window;
}

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!pwaSupported()) return null;
  try {
    return await navigator.serviceWorker.register(SERVICE_WORKER_URL, {
      scope: "/",
    });
  } catch {
    return null;
  }
}

function urlBase64ToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const output = new Uint8Array(new ArrayBuffer(raw.length));
  for (let index = 0; index < raw.length; index += 1) {
    output[index] = raw.charCodeAt(index);
  }
  return output;
}

export type PushSubscriptionInput = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
};

/** Asks for permission (only on a click) and subscribes this browser. */
export async function subscribePush(
  vapidPublicKey: string,
): Promise<PushSubscriptionInput> {
  const registration =
    (await registerServiceWorker()) ??
    (() => {
      throw new Error("Service worker unavailable");
    })();
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Permission denied");
  const ready = await navigator.serviceWorker.ready;
  const subscription =
    (await ready.pushManager.getSubscription()) ??
    (await (registration ?? ready).pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
    }));
  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) {
    throw new Error("Incomplete subscription");
  }
  return {
    endpoint: json.endpoint,
    keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
  };
}

/**
 * Before logout: stop this device's push (server side first, then the
 * browser subscription) and drop every cache the service worker made.
 * Never throws: logout must still happen.
 */
export async function clearDeviceStateBeforeLogout(): Promise<void> {
  try {
    if (pwaSupported()) {
      const registration = await navigator.serviceWorker.getRegistration("/");
      const subscription = registration
        ? await registration.pushManager?.getSubscription()
        : null;
      if (subscription) {
        await fetch("/api/notification-channels/push/revoke", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: subscription.endpoint }),
        }).catch(() => undefined);
        await subscription.unsubscribe().catch(() => false);
      }
    }
  } catch {
    // Logout continues regardless.
  }
  try {
    if (typeof caches !== "undefined") {
      const names = await caches.keys();
      await Promise.all(names.map((name) => caches.delete(name)));
    }
  } catch {
    // Logout continues regardless.
  }
}
