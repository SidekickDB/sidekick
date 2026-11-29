import { init } from "@sidekickdb/admin";
import schema from "@/sidekick.schema";

export const adminDb = init({
  appId: process.env.SIDEKICK_APP_ID!,
  adminToken: process.env.SIDEKICK_APP_ADMIN_TOKEN!,
  schema,
});
