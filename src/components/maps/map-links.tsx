import { MapPin } from "lucide-react";

import { mapSearchUrl, type MapProviderName } from "@/lib/map-links";

/**
 * M12: "search in Amap" links for place names already on a record. No
 * location tracking, no coordinates, no map SDK; the place text only goes
 * to Amap when the user clicks.
 */
export function MapLinks({
  provider,
  places,
}: {
  provider: MapProviderName;
  places: Array<string | null | undefined>;
}) {
  const links = [...new Set(places.map((place) => place?.trim() ?? ""))]
    .map((place) => ({ place, href: mapSearchUrl(provider, place) }))
    .filter(
      (link): link is { place: string; href: string } => link.href !== null,
    );
  if (links.length === 0) return null;

  return (
    <p className="text-muted-foreground mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      {links.map((link) => (
        <a
          className="text-primary inline-flex items-center gap-1 hover:underline"
          href={link.href}
          key={link.place}
          referrerPolicy="no-referrer"
          rel="noopener noreferrer nofollow"
          target="_blank"
          title="在高德地图中搜索（会把地点名称发送给高德）"
        >
          <MapPin aria-hidden="true" className="size-3.5" />
          高德地图：{link.place}
        </a>
      ))}
    </p>
  );
}
