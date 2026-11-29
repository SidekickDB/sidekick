import { init } from "@sidekickdb/react";
import schema from "../sidekick.schema";

export const db = init({
  appId: process.env.NEXT_PUBLIC_INSTANT_APP_ID!,
  schema,
  useDateObjects: true,
});
