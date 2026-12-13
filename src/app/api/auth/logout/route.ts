import { NextResponse, type NextRequest } from "next/server";

import { AuditAction } from "@/generated/prisma/client";
import { appendAuditLog } from "@/server/auth/audit";
import { SESSION_COOKIE_NAME } from "@/server/auth/constants";
import { getRequestContext } from "@/server/auth/request-context";
import { isTrustedRequestOrigin } from "@/server/auth/request-origin";
import {
  findSessionByToken,
  getSessionCookieOptions,
  revokeSession,
} from "@/server/auth/session";
import { getPrismaClient } from "@/server/db/prisma";

export async function POST(request: NextRequest) {
  if (!isTrustedRequestOrigin(request)) {
    return NextResponse.json(
      { message: "请求来源无效" },
      {
        status: 403,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  }

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const context = getRequestContext(request);

  try {
    const prisma = getPrismaClient();
    const session = await findSessionByToken(token);

    await prisma.$transaction(async (transaction) => {
      if (session) {
        await revokeSession(session.id, transaction);
      }

      await appendAuditLog(
        {
          actorUserId: session?.user.id,
          action: AuditAction.LOGOUT,
          targetType: "Session",
          targetId: session?.id,
          ipAddress: context.ipAddress,
        },
        transaction,
      );
    });
  } catch {
    console.error("Logout persistence failed");
  }

  const response = NextResponse.json(
    { redirectTo: "/login" },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
        // M12: also drop browser caches (PWA) for this site on logout.
        "Clear-Site-Data": '"cache"',
      },
    },
  );
  response.cookies.set(
    SESSION_COOKIE_NAME,
    "",
    getSessionCookieOptions(new Date(0)),
  );

  return response;
}
