import { init } from "@sidekickdb/admin";
import schema from "../sidekick.schema";

export const adminDb = init({
  appId: process.env.VITE_INSTANT_APP_ID!,
  adminToken: process.env.INSTANT_APP_ADMIN_TOKEN,
  schema,
  useDateObjects: true,
});
