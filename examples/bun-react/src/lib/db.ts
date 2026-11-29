import { init } from "@sidekickdb/react";
import schema from "../sidekick.schema";

export const db = init({
  appId: process.env.BUN_PUBLIC_SIDEKICK_APP_ID!,
  schema,
  useDateObjects: true,
});
