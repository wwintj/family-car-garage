"use client";

import { CarFront, LayoutDashboard, Menu, Plus } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

const BOTTOM_LINKS = [
  { href: "/dashboard", label: "概览", icon: LayoutDashboard },
  { href: "/dashboard/vehicles", label: "车辆", icon: CarFront },
] as const;

function isCurrentPath(pathname: string, href: string) {
  return href === "/dashboard"
    ? pathname === href
    : pathname === href || pathname.startsWith(`${href}/`);
}

const itemClassName =
  "focus-visible:ring-primary-ring flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-lg text-[11px] font-medium transition-colors outline-none focus-visible:ring-2";

/** Phone-only bottom navigation: overview, vehicles, quick add, menu. */
export function MobileBottomNav({
  isMenuOpen,
  onOpenMenu,
  onOpenQuickAdd,
}: {
  isMenuOpen: boolean;
  onOpenMenu: () => void;
  onOpenQuickAdd: () => void;
}) {
  const pathname = usePathname();

  return (
    <nav
      aria-label="底部导航"
      className="border-border bg-surface-glass fixed inset-x-0 bottom-0 z-40 border-t pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
    >
      <div className="mx-auto grid max-w-md grid-cols-4 gap-1 px-2 py-1">
        {BOTTOM_LINKS.map((item) => {
          const isCurrent = isCurrentPath(pathname, item.href);
          const Icon = item.icon;

          return (
            <Link
              aria-current={isCurrent ? "page" : undefined}
              className={cn(
                itemClassName,
                isCurrent
                  ? "text-primary"
                  : "text-muted-foreground hover:text-foreground",
              )}
              href={item.href}
              key={item.href}
            >
              <Icon aria-hidden="true" className="size-5" />
              {item.label}
            </Link>
          );
        })}
        <button
          className={cn(itemClassName, "text-primary")}
          onClick={onOpenQuickAdd}
          type="button"
        >
          <span className="bg-primary text-primary-foreground flex size-8 items-center justify-center rounded-full shadow-sm">
            <Plus aria-hidden="true" className="size-5" />
          </span>
          记一笔
        </button>
        <button
          aria-controls="dashboard-mobile-drawer"
          aria-expanded={isMenuOpen}
          className={cn(
            itemClassName,
            "text-muted-foreground hover:text-foreground",
          )}
          onClick={onOpenMenu}
          type="button"
        >
          <Menu aria-hidden="true" className="size-5" />
          菜单
        </button>
      </div>
    </nav>
  );
}
