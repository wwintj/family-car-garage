import { generateVapidKeys } from "../src/server/notify/web-push";

/**
 * Usage: pnpm notifications:vapid
 * Prints a new VAPID key pair for browser push (M12) to this terminal only.
 * Put them in the server environment (never in Git); changing them later
 * invalidates every browser subscription.
 */
const keys = generateVapidKeys();
console.log(`WEB_PUSH_VAPID_PUBLIC_KEY=${keys.publicKey}`);
console.log(`WEB_PUSH_VAPID_PRIVATE_KEY=${keys.privateKey}`);
console.log("WEB_PUSH_SUBJECT=mailto:you@example.com");
