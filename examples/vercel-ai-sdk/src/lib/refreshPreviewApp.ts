import { adminDb } from '@/lib/adminDb';
import { PlatformApi } from '@sidekickdb/platform';
import schema from '@/sidekick.schema';
import { id as createId } from '@sidekickdb/core';

// SidekickDB: the same server as src/lib/adminDb.ts; there is no default.
const platformApi = new PlatformApi({
  apiURI: process.env.NEXT_PUBLIC_SIDEKICK_API_URI,
});

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

// SidekickDB: one refresh per chat at a time in this process, so overlapping
// requests for a chat share one temporary app instead of creating one each.
// Two server processes can still race; the server's sweep removes the
// temporary app that lost.
const refreshesInFlight = new Map<string, Promise<string | null>>();

/**
 * Checks if the previewApp for a chat is missing or expiring soon,
 * and provisions a new one if needed.
 *
 * Returns the appId of the (possibly new) preview app, or null if chat not found.
 */
export function refreshPreviewAppIfNeeded(chatId: string) {
  let refresh = refreshesInFlight.get(chatId);
  if (!refresh) {
    refresh = refreshPreviewApp(chatId).finally(() =>
      refreshesInFlight.delete(chatId),
    );
    refreshesInFlight.set(chatId, refresh);
  }
  return refresh;
}

async function refreshPreviewApp(chatId: string) {
  const data = await adminDb.query({
    chats: {
      $: { where: { id: chatId } },
      previewApp: {},
    },
  });

  const chat = data.chats?.[0];
  if (!chat) {
    return null;
  }

  const existingApp = chat.previewApp;
  const now = Date.now();

  if (
    existingApp &&
    new Date(existingApp.expiresAt).getTime() - now >= ONE_DAY_MS
  ) {
    return existingApp.appId;
  }

  const response = await platformApi.createTemporaryApp({
    title: `preview-${chatId.slice(0, 8)}`,
    schema,
  });

  const previewAppId = existingApp?.id || createId();
  await adminDb.transact([
    adminDb.tx.previewApps[previewAppId].update({
      appId: response.app.id,
      expiresAt: new Date(response.expiresMs).toISOString(),
    }),
    adminDb.tx.chats[chatId].link({ previewApp: previewAppId }),
  ]);

  return response.app.id;
}
