import "server-only";

import { analyzeVin, type VinAnalysis } from "@/lib/vin";

export type VinProviderAvailability =
  "AVAILABLE" | "NOT_CONFIGURED" | "NOT_IMPLEMENTED";

export type VinProviderCapability = "STRUCTURE" | "MAKE_MODEL" | "EQUIPMENT";

export type VinDecodeResult = {
  providerId: string;
  /** Structure-only result; a provider that cannot decode returns null fields. */
  analysis: VinAnalysis;
  /** Facts the provider actually returned. Never filled by guessing. */
  facts: Array<{ key: string; label: string; value: string }>;
};

export type VinDecoderProvider = {
  id: string;
  label: string;
  /** Markets the provider is known to cover, e.g. "ALL" or "US". */
  markets: readonly string[];
  capabilities: readonly VinProviderCapability[];
  availability: VinProviderAvailability;
  /** Whether a lookup sends the VIN outside this server. */
  sendsVinExternally: boolean;
  decode(
    vin: string,
    options?: { modelYear?: number | null },
  ): Promise<VinDecodeResult>;
};

export const localStructureVinProvider: VinDecoderProvider = {
  id: "local-structure",
  label: "本地结构检查",
  markets: ["ALL"],
  capabilities: ["STRUCTURE"],
  availability: "AVAILABLE",
  sendsVinExternally: false,
  async decode(vin, options) {
    return {
      providerId: "local-structure",
      analysis: analyzeVin(vin, { modelYear: options?.modelYear ?? null }),
      facts: [],
    };
  },
};

/**
 * Registered providers. Online decoders are intentionally not registered in
 * M2: they need the outbound request safeguards planned for M3 and explicit
 * user consent before a VIN leaves the server.
 */
const providers: readonly VinDecoderProvider[] = [localStructureVinProvider];

export function listVinProviders(): readonly VinDecoderProvider[] {
  return providers;
}

export function hasOnlineVinDecoder(): boolean {
  return providers.some(
    (provider) =>
      provider.availability === "AVAILABLE" &&
      provider.capabilities.includes("MAKE_MODEL"),
  );
}

export type VinProviderSummaryDto = {
  id: string;
  label: string;
  availability: VinProviderAvailability;
  capabilities: VinProviderCapability[];
  sendsVinExternally: boolean;
};

export function summarizeVinProviders(): VinProviderSummaryDto[] {
  return providers.map((provider) => ({
    id: provider.id,
    label: provider.label,
    availability: provider.availability,
    capabilities: [...provider.capabilities],
    sendsVinExternally: provider.sendsVinExternally,
  }));
}
