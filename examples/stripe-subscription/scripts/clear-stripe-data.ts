/**
 * Clear Stripe-related data for a user (useful when switching between test/live mode).
 *
 * Usage (SidekickDB: tsx loads no env file by itself):
 *   npx tsx --env-file=.env.local scripts/clear-stripe-data.ts <email>
 */

import { init } from "@sidekickdb/admin";
import schema from "../src/sidekick.schema";

const adminDb = init({
  appId: process.env.NEXT_PUBLIC_SIDEKICK_APP_ID!,
  // SidekickDB: your server's URL; there is no default server.
  apiURI: process.env.NEXT_PUBLIC_SIDEKICK_API_URI,
  adminToken: process.env.SIDEKICK_APP_ADMIN_TOKEN!,
  schema,
});

async function main() {
  const [email] = process.argv.slice(2);

  if (!email) {
    console.log("Usage: npx tsx --env-file=.env.local scripts/clear-stripe-data.ts <email>");
    process.exit(1);
  }

  const { $users } = await adminDb.query({
    $users: { $: { where: { email } } },
  });

  const user = $users[0];
  if (!user) {
    console.error(`User not found: ${email}`);
    process.exit(1);
  }

  await adminDb.transact(
    adminDb.tx.$users[user.id].update({
      stripeCustomerId: null,
      subscriptionStatus: null,
      cancelAt: null,
    })
  );

  console.log(`Cleared Stripe data for: ${email}`);
}

main().catch(console.error);
