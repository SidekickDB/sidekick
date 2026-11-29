import { init } from "@sidekickdb/react-native";
import schema from "../instant.schema";

export const db = init({
  appId: process.env.EXPO_PUBLIC_SIDEKICK_APP_ID!,
  schema,
});
