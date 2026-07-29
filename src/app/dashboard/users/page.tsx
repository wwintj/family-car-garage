import { redirect } from "next/navigation";

import { UserManagement } from "@/components/users/user-management";
import { listManagedUsers } from "@/server/admin/user-queries";

import { requireDashboardUser } from "../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function UsersPage() {
  const { user } = await requireDashboardUser();

  if (user.role !== "SUPER_ADMIN") {
    redirect("/dashboard?notice=users-forbidden");
  }

  const users = await listManagedUsers();

  return <UserManagement currentUserId={user.id} initialUsers={users} />;
}
