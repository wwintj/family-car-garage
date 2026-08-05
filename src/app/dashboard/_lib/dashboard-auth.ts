import "server-only";

import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { AUTHENTICATED_REQUEST_PATH_HEADER } from "@/lib/auth-navigation";
import { getLoginUrl } from "@/server/auth/authenticated-redirect";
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
      const requestHeaders = await headers();
      redirect(
        getLoginUrl(requestHeaders.get(AUTHENTICATED_REQUEST_PATH_HEADER)),
      );
    }

    throw error;
  }
});
