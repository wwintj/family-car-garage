import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";

import {
  AuthenticationError,
  PasswordChangeRequiredError,
  requireUser,
} from "@/server/auth/current-user";

export const requireDashboardUser = cache(async () => {
  try {
    return await requireUser();
  } catch (error) {
    if (error instanceof PasswordChangeRequiredError) {
      redirect("/account/change-password");
    }

    if (error instanceof AuthenticationError) {
      redirect("/login");
    }

    throw error;
  }
});
