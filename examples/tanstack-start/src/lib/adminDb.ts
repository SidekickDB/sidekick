import { init } from "@sidekickdb/admin";
import schema from "../sidekick.schema";

const appId = process.env.VITE_INSTANT_APP_ID!;
const adminToken = process.env.INSTANT_APP_ADMIN_TOKEN;

export const adminDb = init({
  appId,
  adminToken,
  schema,
  useDateObjects: true,
});
