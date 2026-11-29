import { init, id, tx } from "@sidekickdb/solidjs";
import schema from "../sidekick.schema";

export { id, tx };

export const db = init({
  appId: import.meta.env.VITE_SIDEKICK_APP_ID!,
  // SidekickDB: your server's URL; there is no default server.
  apiURI: import.meta.env.VITE_SIDEKICK_API_URI,
  schema,
  useDateObjects: true,
});

export const chatRoom = db.room("chat", "lobby");
