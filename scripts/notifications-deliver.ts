import "dotenv/config";

import { getPrismaClient } from "../src/server/db/prisma";
import {
  newDeliveryHolder,
  runDeliveryJob,
} from "../src/server/notify/notify-delivery";
import { parseIntervalSeconds } from "../src/server/reminders/reminder-validation";

/**
 * Usage: pnpm notifications:deliver [--loop] [--interval=<seconds>]
 * Forwards in-app notifications to external channels (M12). One run by
 * default (cron / systemd timer, after reminders:run); --loop keeps going.
 * Exit codes: 0 done, 1 error, 2 some deliveries errored, 3 lease busy.
 */
async function runOnce(holder: string): Promise<number> {
  const result = await runDeliveryJob({ trigger: "SCHEDULED", holder });
  if (result.status === "BUSY") {
    console.log(JSON.stringify({ status: "BUSY" }));
    return 3;
  }
  // Counts only: never message contents or channel targets.
  console.log(JSON.stringify(result));
  return result.status === "SUCCEEDED"
    ? 0
    : result.status === "PARTIAL"
      ? 2
      : 1;
}

async function main() {
  const args = process.argv.slice(2);
  const loop = args.includes("--loop");
  const intervalSeconds = parseIntervalSeconds(
    args
      .find((arg) => arg.startsWith("--interval="))
      ?.slice("--interval=".length),
  );
  const holder = newDeliveryHolder();

  if (!loop) {
    process.exitCode = await runOnce(holder);
    return;
  }

  let stopping = false;
  const stop = () => {
    stopping = true;
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  while (!stopping) {
    await runOnce(holder).catch(() => {
      console.error("Notification delivery run failed");
    });
    for (let waited = 0; waited < intervalSeconds && !stopping; waited += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}

main()
  .catch(() => {
    console.error("Notification delivery failed");
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      await getPrismaClient().$disconnect();
    } catch {
      // Nothing to close.
    }
  });
