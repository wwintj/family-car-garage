import { cookies } from "next/headers";

import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { ServiceWorkerRegistrar } from "@/components/pwa/service-worker-registrar";
import type { QuickAddVehicle } from "@/lib/quick-add";
import { parseThemePreference, THEME_COOKIE_NAME } from "@/lib/theme";
import { isAiAssistantVisible } from "@/server/ai/ai-queries";
import { getUnreadNotificationCount } from "@/server/reminders/reminder-queries";
import { listVehiclesForUser } from "@/server/vehicles/vehicle-queries";

import { requireDashboardUser } from "./_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const { user } = await requireDashboardUser();
  const cookieStore = await cookies();
  const themePreference = parseThemePreference(
    cookieStore.get(THEME_COOKIE_NAME)?.value,
  );
  // Same ACL-filtered query as the vehicle list page; only active vehicles
  // and only the fields the quick-add picker needs reach the client.
  const vehicles = await listVehiclesForUser({ id: user.id, role: user.role });
  const quickAddVehicles: QuickAddVehicle[] = vehicles
    .filter((vehicle) => vehicle.status === "ACTIVE")
    .map((vehicle) => ({
      id: vehicle.id,
      name: vehicle.name,
      powertrain: vehicle.powertrain,
    }));

  // Super admins always see the entry (it explains why AI is off). For others
  // it only appears when AI is usable; this check never throws, so AI problems
  // cannot break the dashboard.
  const aiAssistantVisible =
    user.role === "SUPER_ADMIN" || (await isAiAssistantVisible(user));

  // Same rule: a notification problem never breaks the dashboard.
  const unreadCount = await getUnreadNotificationCount(user).catch(() => 0);

  return (
    <DashboardShell
      aiAssistantVisible={aiAssistantVisible}
      displayName={user.displayName}
      quickAddVehicles={quickAddVehicles}
      role={user.role}
      themePreference={themePreference}
      unreadCount={unreadCount}
    >
      <ServiceWorkerRegistrar />
      {children}
    </DashboardShell>
  );
}
