import { init } from "@sidekickdb/react";
import schema from "../sidekick.schema";

const appId = import.meta.env.VITE_INSTANT_APP_ID;

export const clientDb = init({
  appId,
  schema,
  useDateObjects: true,
  firstPartyPath: "/api/instant",
});
