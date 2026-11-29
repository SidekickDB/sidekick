import { init } from '@sidekickdb/svelte';
import schema from '../instant.schema';

export const db = init({
  appId: import.meta.env.VITE_SIDEKICK_APP_ID!,
  schema,
  useDateObjects: true,
});
