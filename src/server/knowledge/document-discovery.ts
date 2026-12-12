import type { DocumentDiscoveryStatusDto } from "@/lib/knowledge-types";

/**
 * Official document discovery. Every provider declares what it would cover;
 * none is available in M4 because no legal, public and working official
 * source has been verified. Nothing here makes network requests, scrapes
 * pages or works around logins, anti-bot checks or paywalls.
 */
export type DocumentDiscoveryProvider = {
  id: string;
  label: string;
  brands: readonly string[];
  markets: readonly string[];
  modelYears: { from: number | null; to: number | null };
  capabilities: readonly (
    "owner-manual" | "maintenance-schedule" | "bulletins"
  )[];
  status: { available: false; reason: string };
};

const UNVERIFIED =
  "未验证存在合法、公开、可用的官方接口，请手动上传资料或记录官方入口链接。";

export const DOCUMENT_DISCOVERY_PROVIDERS: readonly DocumentDiscoveryProvider[] =
  [
    {
      id: "bmw-cn",
      label: "BMW 中国（官方手册）",
      brands: ["BMW"],
      markets: ["CN"],
      modelYears: { from: null, to: null },
      capabilities: ["owner-manual", "maintenance-schedule"],
      status: { available: false, reason: UNVERIFIED },
    },
    {
      id: "wuling-cn",
      label: "五菱（官方手册）",
      brands: ["五菱", "Wuling"],
      markets: ["CN"],
      modelYears: { from: null, to: null },
      capabilities: ["owner-manual"],
      status: { available: false, reason: UNVERIFIED },
    },
  ];

export function getDocumentDiscoveryStatus(): DocumentDiscoveryStatusDto[] {
  return DOCUMENT_DISCOVERY_PROVIDERS.map((provider) => ({
    id: provider.id,
    label: provider.label,
    available: provider.status.available,
    reason: provider.status.reason,
  }));
}
