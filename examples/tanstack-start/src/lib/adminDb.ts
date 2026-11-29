import { init } from "@sidekickdb/admin";
import schema from "../sidekick.schema";

const appId = process.env.VITE_SIDEKICK_APP_ID!;
const adminToken = process.env.SIDEKICK_APP_ADMIN_TOKEN;

export const adminDb = init({
  appId,
  adminToken,
  schema,
  useDateObjects: true,
});
