import { NextResponse } from "next/server";

import { businessToday } from "@/lib/business-date";
import { buildIcs } from "@/lib/ics";
import { appendAuditLog } from "@/server/auth/audit";
import {
  contentDisposition,
  withKnowledgeRoute,
} from "@/server/knowledge/knowledge-http";
import { getCalendarExportEvents } from "@/server/reminders/reminder-queries";

/**
 * M12: download of the viewer's due dates as an ICS file (same ACL as the
 * calendar page). No subscription URL: that would need a long-lived link
 * that works without signing in. Audited like the CSV export.
 */
export const GET = withKnowledgeRoute<unknown>(
  {
    adminOnly: false,
    failureMessage: "日历暂时无法导出，请稍后重试",
    readOnly: true,
  },
  async ({ actor, viewer }) => {
    const now = new Date();
    const { events, vehicleCount } = await getCalendarExportEvents(viewer, now);
    const body = buildIcs({ calendarName: "家庭车库", events, now });

    await appendAuditLog({
      actorUserId: actor.userId,
      action: "CALENDAR_EXPORTED",
      targetType: "Calendar",
      targetId: null,
      metadata: { eventCount: events.length, vehicleCount },
      ipAddress: actor.ipAddress,
    });

    return new NextResponse(body, {
      status: 200,
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": contentDisposition(
          "attachment",
          `家庭车库-${businessToday(now)}.ics`,
        ),
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  },
);
