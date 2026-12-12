"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { formatQuantity } from "@/lib/inventory-math";
import type { VehicleRefDto } from "@/lib/inventory-types";
import { cn } from "@/lib/utils";

/**
 * Client-generated idempotency key (UUID v4). Falls back to getRandomValues
 * where randomUUID is unavailable (plain-http LAN access).
 */
export function newIdempotencyKey(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0"));
  return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex.slice(6, 8).join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10).join("")}`;
}

export function qty(value: string, unit?: string): string {
  const text = formatQuantity(value);
  return unit ? `${text} ${unit}` : text;
}

export function yuan(value: string | null): string {
  if (value === null) return "未知";
  const [whole, fraction = "00"] = value.split(".");
  const negative = whole!.startsWith("-");
  const digits = negative ? whole!.slice(1) : whole!;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${negative ? "-" : ""}¥${grouped}.${fraction.padEnd(2, "0").slice(0, 2)}`;
}

/** Unit cost: 4 decimals stored, shown with at least 2. */
export function unitCost(value: string | null): string {
  if (value === null) return "成本未知";
  const [whole, fraction = ""] = value.split(".");
  const trimmed = fraction.replace(/0+$/, "").padEnd(2, "0");
  return `¥${whole}.${trimmed}`;
}

export function vehicleLabel(vehicle: VehicleRefDto): string | null {
  if (!vehicle) return null;
  return vehicle.kind === "visible" ? vehicle.name : "其他车辆";
}

const TABS = [
  { href: "/dashboard/parts", label: "零件目录", exact: true },
  { href: "/dashboard/parts/purchases", label: "采购记录", exact: false },
  { href: "/dashboard/parts/shopping", label: "补货与准备清单", exact: false },
] as const;

export function InventoryTabs() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="零件库存"
      className="border-border mt-6 flex gap-1 overflow-x-auto border-b"
    >
      {TABS.map((tab) => {
        const active = tab.exact
          ? pathname === tab.href
          : pathname === tab.href || pathname.startsWith(`${tab.href}/`);
        return (
          <Link
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm whitespace-nowrap",
              active
                ? "border-primary text-foreground font-medium"
                : "text-muted-foreground hover:text-foreground border-transparent",
            )}
            href={tab.href}
            key={tab.href}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** A stored product link: shown as text, opened only on an explicit click. */
export function ProductLink({ url }: { url: string }) {
  return (
    <a
      className="text-primary break-all underline-offset-2 hover:underline"
      href={url}
      rel="noopener noreferrer nofollow"
      target="_blank"
    >
      {url.length > 60 ? `${url.slice(0, 57)}…` : url}
    </a>
  );
}
