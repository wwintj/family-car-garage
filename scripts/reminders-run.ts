import "dotenv/config";

import { getPrismaClient } from "../src/server/db/prisma";
import {
  newLeaseHolder,
  runReminderJob,
} from "../src/server/reminders/reminder-job";
import { parseIntervalSeconds } from "../src/server/reminders/reminder-validation";

/**
 * Usage: pnpm reminders:run [--loop] [--interval=<seconds>]
 * One run by default (for cron or a systemd timer); --loop keeps running.
 * Exit codes: 0 done, 1 error, 2 some vehicles failed (retried next run),
 * 3 another run holds the lease.
 */
async function runOnce(holder: string): Promise<number> {
  const result = await runReminderJob({ trigger: "SCHEDULED", holder });

  if (result.status === "BUSY") {
    console.log(JSON.stringify({ status: "BUSY" }));
    return 3;
  }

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
  const intervalArg = args
    .find((arg) => arg.startsWith("--interval="))
    ?.slice("--interval=".length);
  const intervalSeconds = parseIntervalSeconds(intervalArg);
  const holder = newLeaseHolder();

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
      console.error("Reminder run failed");
    });
    for (let waited = 0; waited < intervalSeconds && !stopping; waited += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}

main()
  .catch(() => {
    console.error("Reminder job failed");
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      await getPrismaClient().$disconnect();
    } catch {
      // Nothing to close (for example, the configuration was invalid).
    }
  });
