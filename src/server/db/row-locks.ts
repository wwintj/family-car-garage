import "server-only";

import type { Prisma } from "@/generated/prisma/client";

type RowLockClient = Pick<Prisma.TransactionClient, "$queryRaw">;

export async function lockUserRow(
  client: RowLockClient,
  userId: string,
): Promise<void> {
  await client.$queryRaw<Array<{ id: string }>>`
    SELECT \`id\` FROM \`User\` WHERE \`id\` = ${userId} FOR UPDATE
  `;
}

export async function lockUserRows(
  client: RowLockClient,
  userIds: readonly string[],
): Promise<void> {
  const orderedUserIds = [...new Set(userIds)].sort();

  for (const userId of orderedUserIds) {
    await lockUserRow(client, userId);
  }
}

export async function lockSessionRow(
  client: RowLockClient,
  sessionId: string,
): Promise<void> {
  await client.$queryRaw<Array<{ id: string }>>`
    SELECT \`id\`
    FROM \`Session\`
    WHERE \`id\` = ${sessionId}
    FOR UPDATE
  `;
}

export async function lockVehicleRow(
  client: RowLockClient,
  vehicleId: string,
): Promise<void> {
  await client.$queryRaw<Array<{ id: string }>>`
    SELECT \`id\`
    FROM \`Vehicle\`
    WHERE \`id\` = ${vehicleId}
    FOR UPDATE
  `;
}

export async function lockVehicleAccessRow(
  client: RowLockClient,
  vehicleId: string,
  userId: string,
): Promise<void> {
  await client.$queryRaw<Array<{ id: string }>>`
    SELECT \`id\`
    FROM \`VehicleAccess\`
    WHERE \`vehicleId\` = ${vehicleId} AND \`userId\` = ${userId}
    FOR UPDATE
  `;
}

export async function lockEnergyRecordRow(
  client: RowLockClient,
  recordId: string,
): Promise<void> {
  await client.$queryRaw<Array<{ id: string }>>`
    SELECT \`id\`
    FROM \`EnergyRecord\`
    WHERE \`id\` = ${recordId}
    FOR UPDATE
  `;
}

export async function lockLatestEnergyRecordVersionRow(
  client: RowLockClient,
  recordId: string,
): Promise<void> {
  await client.$queryRaw<Array<{ id: string }>>`
    SELECT \`id\`
    FROM \`EnergyRecordVersion\`
    WHERE \`energyRecordId\` = ${recordId}
    ORDER BY \`versionNumber\` DESC
    LIMIT 1
    FOR UPDATE
  `;
}

export async function lockServiceRecordRow(
  client: RowLockClient,
  recordId: string,
): Promise<void> {
  await client.$queryRaw<Array<{ id: string }>>`
    SELECT \`id\`
    FROM \`ServiceRecord\`
    WHERE \`id\` = ${recordId}
    FOR UPDATE
  `;
}

export async function lockLatestServiceRecordVersionRow(
  client: RowLockClient,
  recordId: string,
): Promise<void> {
  await client.$queryRaw<Array<{ id: string }>>`
    SELECT \`id\`
    FROM \`ServiceRecordVersion\`
    WHERE \`serviceRecordId\` = ${recordId}
    ORDER BY \`versionNumber\` DESC
    LIMIT 1
    FOR UPDATE
  `;
}

export async function lockServiceItemRow(
  client: RowLockClient,
  itemId: string,
): Promise<void> {
  await client.$queryRaw<Array<{ id: string }>>`
    SELECT \`id\`
    FROM \`ServiceItem\`
    WHERE \`id\` = ${itemId}
    FOR UPDATE
  `;
}

export async function lockLatestServiceItemVersionRow(
  client: RowLockClient,
  itemId: string,
): Promise<void> {
  await client.$queryRaw<Array<{ id: string }>>`
    SELECT \`id\`
    FROM \`ServiceItemVersion\`
    WHERE \`serviceItemId\` = ${itemId}
    ORDER BY \`versionNumber\` DESC
    LIMIT 1
    FOR UPDATE
  `;
}

export async function lockSystemStateRow(
  client: RowLockClient,
  stateId: string,
): Promise<void> {
  await client.$queryRaw<Array<{ id: string }>>`
    SELECT \`id\` FROM \`SystemState\` WHERE \`id\` = ${stateId} FOR UPDATE
  `;
}
