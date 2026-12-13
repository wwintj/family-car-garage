"use client";

import { useEffect } from "react";

import { registerServiceWorker } from "./pwa-client";

/** Registers the M12 service worker on signed-in pages (renders nothing). */
export function ServiceWorkerRegistrar() {
  useEffect(() => {
    void registerServiceWorker();
  }, []);
  return null;
}
