import { DashboardShell } from "@/components/dashboard/dashboard-shell";

import { requireDashboardUser } from "./_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const { user } = await requireDashboardUser();

  return (
    <DashboardShell displayName={user.displayName} role={user.role}>
      {children}
    </DashboardShell>
  );
}
