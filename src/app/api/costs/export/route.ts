import { NextResponse } from "next/server";

import {
  COST_BASIS_LABELS,
  COST_CATEGORY_LABELS,
  COST_SOURCE_LABELS,
  toCsv,
} from "@/lib/cost-report";
import { appendAuditLog } from "@/server/auth/audit";
import { getCostExportForUser } from "@/server/costs/cost-queries";
import { costQuerySchema } from "@/server/finance/finance-validation";
import {
  contentDisposition,
  withKnowledgeRoute,
} from "@/server/knowledge/knowledge-http";

/**
 * CSV of the cost rows the viewer may see (same ACL as /dashboard/costs).
 * Audited; cells that a spreadsheet would run as formulas are neutralised.
 */
export const GET = withKnowledgeRoute<unknown>(
  {
    adminOnly: false,
    failureMessage: "费用暂时无法导出，请稍后重试",
    readOnly: true,
  },
  async ({ request, actor, viewer }) => {
    const params = request.nextUrl.searchParams;
    const query = costQuerySchema.parse({
      basis: params.get("basis") ?? undefined,
      year: params.get("year"),
      month: params.get("month"),
      vehicleId: params.get("vehicleId"),
    });
    const { report, label, vehicleId, names } = await getCostExportForUser(
      viewer,
      query,
    );

    const rows: (string | number | null)[][] = [
      [
        "日期",
        "截止日期",
        "车辆",
        "类别",
        "来源",
        "名称",
        `金额（${COST_BASIS_LABELS[query.basis]}）`,
        "原始总额",
        "估算",
      ],
      ...report.rows.map((row) => [
        row.date,
        row.endDate,
        row.vehicleId ? (names.get(row.vehicleId) ?? "") : "家庭公共",
        COST_CATEGORY_LABELS[row.category],
        COST_SOURCE_LABELS[row.source],
        row.title,
        row.amount ?? "未知",
        row.fullAmount ?? "",
        row.estimated ? "是" : "",
      ]),
      [],
      ["实际合计", report.totals.actual],
      ["估算合计", report.totals.estimated],
      ["金额未知条数", report.totals.unknownCount],
    ];

    await appendAuditLog({
      actorUserId: actor.userId,
      action: "COST_EXPORTED",
      targetType: "CostReport",
      targetId: null,
      metadata: {
        basis: query.basis,
        period: label,
        vehicleId,
        rowCount: report.rows.length,
      },
      ipAddress: actor.ipAddress,
    });

    const fileName = `费用-${COST_BASIS_LABELS[query.basis]}-${label}.csv`;
    return new NextResponse(toCsv(rows), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": contentDisposition("attachment", fileName),
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  },
);
