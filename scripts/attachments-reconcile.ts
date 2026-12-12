import "dotenv/config";

import { getServerEnv } from "../src/lib/env";
import { getPrismaClient } from "../src/server/db/prisma";
import { reconcileAttachments } from "../src/server/knowledge/attachment-reconcile";

/**
 * Usage: pnpm attachments:reconcile [--apply] [--verify-hashes]
 * Report-only unless --apply is given. Never deletes files in private storage.
 */
async function main() {
  const args = new Set(process.argv.slice(2));
  const env = getServerEnv();
  const report = await reconcileAttachments({
    dirs: { privateDir: env.PRIVATE_UPLOAD_DIR, tempDir: env.TEMP_UPLOAD_DIR },
    apply: args.has("--apply"),
    verifyHashes: args.has("--verify-hashes"),
  });

  console.log(JSON.stringify(report, null, 2));

  const problems =
    report.missingFiles.length +
    report.hashMismatches.length +
    report.orphanStoredFiles.length;

  process.exitCode = problems > 0 ? 2 : 0;
}

main()
  .catch(() => {
    console.error("Attachment reconcile failed");
    process.exitCode = 1;
  })
  .finally(async () => {
    await getPrismaClient().$disconnect();
  });
