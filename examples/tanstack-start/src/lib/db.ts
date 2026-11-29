import { init } from "@sidekickdb/react";
import schema from "../sidekick.schema";

export const clientDb = init({
  appId: import.meta.env.VITE_SIDEKICK_APP_ID!,
  schema,
  useDateObjects: true,
  firstPartyPath: "/api/sidekick",
});
