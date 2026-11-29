import { init } from "@sidekickdb/solidjs";
import schema from "../instant.schema";

export const db = init({
  appId: import.meta.env.VITE_SIDEKICK_APP_ID!,
  schema,
  useDateObjects: true,
});
