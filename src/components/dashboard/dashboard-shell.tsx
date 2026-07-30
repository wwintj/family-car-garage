"use client";

import { useEffect, useRef, useState } from "react";
import {
  CarFront,
  CircleGauge,
  KeyRound,
  LayoutDashboard,
  Menu,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { ChangePasswordDialog } from "@/components/change-password-dialog";
import { LogoutButton } from "@/components/logout-button";
import { Button } from "@/components/ui/button";
import { APP_NAME } from "@/lib/constants";
import { getRoleLabel, type UserRole } from "@/lib/role-labels";
import { cn } from "@/lib/utils";

type DashboardShellProps = {
  children: React.ReactNode;
  displayName: string;
  role: UserRole;
};

const NAVIGATION = [
  {
    href: "/dashboard",
    label: "概览",
    icon: LayoutDashboard,
    roles: ["SUPER_ADMIN", "FAMILY_ADMIN", "MEMBER"],
  },
  {
    href: "/dashboard/vehicles",
    label: "车辆管理",
    icon: CarFront,
    roles: ["SUPER_ADMIN", "FAMILY_ADMIN", "MEMBER"],
  },
  {
    href: "/dashboard/users",
    label: "用户管理",
    icon: Users,
    roles: ["SUPER_ADMIN"],
  },
] as const;

function UserSummary({
  displayName,
  role,
}: Pick<DashboardShellProps, "displayName" | "role">) {
  const avatarCharacter = Array.from(displayName.trim())[0] ?? "家";

  return (
    <div className="flex min-w-0 items-center gap-3">
      <span
        aria-hidden="true"
        className="bg-primary-soft text-primary flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold"
      >
        {avatarCharacter}
      </span>
      <div className="min-w-0">
        <p className="text-foreground truncate text-sm font-semibold">
          {displayName || "家庭用户"}
        </p>
        <p className="text-muted-foreground truncate text-xs">
          {getRoleLabel(role)}
        </p>
      </div>
    </div>
  );
}

function AccountActions({
  onChangePassword,
}: {
  onChangePassword: () => void;
}) {
  return (
    <div className="space-y-2">
      <Button
        className="w-full"
        onClick={onChangePassword}
        type="button"
        variant="outline"
      >
        <KeyRound aria-hidden="true" className="size-4" />
        修改密码
      </Button>
      <LogoutButton className="w-full" />
    </div>
  );
}

function DashboardNavigation({
  onNavigate,
  role,
}: {
  onNavigate?: () => void;
  role: UserRole;
}) {
  const pathname = usePathname();
  const visibleNavigation = NAVIGATION.filter((item) =>
    (item.roles as readonly UserRole[]).includes(role),
  );

  return (
    <nav aria-label="后台导航" className="space-y-1">
      {visibleNavigation.map((item) => {
        const isCurrent =
          item.href === "/dashboard"
            ? pathname === item.href
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
        const Icon = item.icon;

        return (
          <Link
            aria-current={isCurrent ? "page" : undefined}
            className={cn(
              "flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors",
              isCurrent
                ? "bg-primary-soft text-primary"
                : "text-muted-foreground hover:bg-surface-soft hover:text-foreground",
            )}
            href={item.href}
            key={item.href}
            onClick={onNavigate}
          >
            <Icon aria-hidden="true" className="size-5 shrink-0" />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

function Brand() {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span className="bg-primary-soft text-primary flex size-10 shrink-0 items-center justify-center rounded-xl">
        <CircleGauge aria-hidden="true" className="size-5" />
      </span>
      <div className="min-w-0">
        <p className="text-foreground truncate text-sm font-semibold">
          {APP_NAME}
        </p>
        <p className="text-muted-foreground truncate text-xs">家庭车辆管理</p>
      </div>
    </div>
  );
}

export function DashboardShell({
  children,
  displayName,
  role,
}: DashboardShellProps) {
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);
  const [
    shouldOpenChangePasswordAfterDrawer,
    setShouldOpenChangePasswordAfterDrawer,
  ] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const wasDrawerOpenRef = useRef(false);
  const changePasswordFrameRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isDrawerOpen) {
      if (wasDrawerOpenRef.current) {
        menuButtonRef.current?.focus();
      }

      wasDrawerOpenRef.current = false;
      return;
    }

    wasDrawerOpenRef.current = true;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsDrawerOpen(false);
      }
    }

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [isDrawerOpen]);

  useEffect(() => {
    if (isDrawerOpen || !shouldOpenChangePasswordAfterDrawer) {
      return;
    }

    changePasswordFrameRef.current = window.requestAnimationFrame(() => {
      changePasswordFrameRef.current = null;
      setShouldOpenChangePasswordAfterDrawer(false);
      setIsChangePasswordOpen(true);
    });

    return () => {
      if (changePasswordFrameRef.current !== null) {
        window.cancelAnimationFrame(changePasswordFrameRef.current);
        changePasswordFrameRef.current = null;
      }
    };
  }, [isDrawerOpen, shouldOpenChangePasswordAfterDrawer]);

  useEffect(() => {
    const desktopMediaQuery = window.matchMedia("(min-width: 1024px)");

    function handleDesktopChange(event: MediaQueryListEvent) {
      if (event.matches) {
        setIsDrawerOpen(false);
      }
    }

    desktopMediaQuery.addEventListener("change", handleDesktopChange);

    return () => {
      desktopMediaQuery.removeEventListener("change", handleDesktopChange);
    };
  }, []);

  function openChangePasswordFromDrawer() {
    setShouldOpenChangePasswordAfterDrawer(true);
    setIsDrawerOpen(false);
  }

  return (
    <div className="bg-background min-h-dvh overflow-x-hidden">
      <aside className="border-border bg-surface fixed inset-y-0 left-0 hidden w-[264px] border-r lg:flex lg:flex-col">
        <div className="border-border border-b px-6 py-5">
          <Brand />
        </div>
        <div className="flex-1 px-4 py-6">
          <DashboardNavigation role={role} />
        </div>
        <div className="border-border space-y-4 border-t p-4">
          <UserSummary displayName={displayName} role={role} />
          <AccountActions
            onChangePassword={() => setIsChangePasswordOpen(true)}
          />
        </div>
      </aside>

      <div className="min-w-0 lg:pl-[264px]">
        <header className="border-border bg-surface sticky top-0 z-30 flex min-h-16 items-center justify-between border-b px-4 sm:px-6 lg:hidden">
          <Brand />
          <Button
            aria-controls="dashboard-mobile-drawer"
            aria-expanded={isDrawerOpen}
            aria-label="打开导航菜单"
            onClick={() => setIsDrawerOpen(true)}
            ref={menuButtonRef}
            size="icon"
            variant="ghost"
          >
            <Menu aria-hidden="true" className="size-5" />
          </Button>
        </header>

        <main className="min-w-0 px-4 py-7 sm:px-6 sm:py-8 lg:px-8 lg:py-10">
          {children}
        </main>
      </div>

      {isDrawerOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            aria-label="关闭导航菜单"
            className="bg-foreground/30 absolute inset-0"
            onClick={() => setIsDrawerOpen(false)}
            type="button"
          />
          <aside
            aria-label="移动端后台导航"
            aria-modal="true"
            className="bg-surface absolute inset-y-0 left-0 flex max-w-full flex-col shadow-xl"
            id="dashboard-mobile-drawer"
            role="dialog"
            style={{ width: "min(320px, calc(100vw - 48px))" }}
          >
            <div className="border-border flex items-center justify-between gap-3 border-b px-4 py-3">
              <Brand />
              <Button
                aria-label="关闭导航菜单"
                onClick={() => setIsDrawerOpen(false)}
                ref={closeButtonRef}
                size="icon"
                variant="ghost"
              >
                <X aria-hidden="true" className="size-5" />
              </Button>
            </div>
            <div className="flex-1 overflow-y-auto px-4 py-6">
              <DashboardNavigation
                onNavigate={() => setIsDrawerOpen(false)}
                role={role}
              />
            </div>
            <div className="border-border space-y-4 border-t p-4">
              <UserSummary displayName={displayName} role={role} />
              <AccountActions onChangePassword={openChangePasswordFromDrawer} />
            </div>
          </aside>
        </div>
      ) : null}

      <ChangePasswordDialog
        onOpenChange={setIsChangePasswordOpen}
        open={isChangePasswordOpen}
      />
    </div>
  );
}
