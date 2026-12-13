/**
 * M12 map links: Amap's public URI (no key, no SDK, no coordinates). The
 * place text only leaves the site when the user clicks the link.
 */
export type MapProviderName = "amap" | "none";

export function mapSearchUrl(
  provider: MapProviderName,
  place: string | null | undefined,
): string | null {
  const keyword = (place ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  if (provider !== "amap" || keyword.length < 2) return null;
  const params = new URLSearchParams({
    keyword,
    src: "family-car-garage",
    callnative: "0",
  });
  return `https://uri.amap.com/search?${params.toString()}`;
}

export function mapProviderFromEnv(
  env: Record<string, string | undefined>,
): MapProviderName {
  return env.MAP_PROVIDER?.trim() === "none" ? "none" : "amap";
}
