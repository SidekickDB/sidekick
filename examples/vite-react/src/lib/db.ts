import { init } from "@sidekickdb/react";
import schema from "../sidekick.schema";

export const db = init({
  appId: import.meta.env.VITE_INSTANT_APP_ID,
  schema,
  useDateObjects: true,
});
