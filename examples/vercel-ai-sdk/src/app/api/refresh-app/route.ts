import { SidekickAPIError } from '@sidekickdb/core';
import { refreshPreviewAppIfNeeded } from '@/lib/refreshPreviewApp';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const { chatId } = body as { chatId?: string };

  if (!chatId) {
    return Response.json({ error: 'Missing chatId.' }, { status: 400 });
  }

  // SidekickDB: a refused temporary app (turned off on the server, or a
  // limit reached) comes back with the server's status and message.
  let appId: string | null;
  try {
    appId = await refreshPreviewAppIfNeeded(chatId);
  } catch (err) {
    console.error('Failed to refresh the preview app', err);
    const status = err instanceof SidekickAPIError ? err.status : 500;
    const message =
      err instanceof Error ? err.message : 'Could not create a preview app.';
    return Response.json({ error: message }, { status });
  }

  if (!appId) {
    return Response.json({ error: 'Chat not found.' }, { status: 404 });
  }

  return Response.json({ appId });
}
