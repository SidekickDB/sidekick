import type {
  SidekickRouteHandlerBody,
  SidekickRouteHandlerPayloadByType,
} from './routeHandlerProtocol.ts';

type CreateRouteHandlerConfig = {
  appId: string;
};

// SidekickDB: the cookie's name before the rename. A request that still
// carries it gets it expired (one-time migration).
const oldCookieName = (appId: string) => `instant_user_${appId}`;

function hasCookie(req: Request, name: string): boolean {
  return (req.headers.get('cookie') ?? '')
    .split(';')
    .some((c) => c.trim().startsWith(name + '='));
}

function createUserSyncResponse(
  config: CreateRouteHandlerConfig,
  user: SidekickRouteHandlerPayloadByType['sync-user']['user'],
  req: Request,
) {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (user && user.refresh_token) {
    // 7 day expiry
    headers.append(
      'Set-Cookie',
      `sidekick_user_${config.appId}=${encodeURIComponent(JSON.stringify(user))}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=604800`,
    );
  } else {
    // remove the cookie (some browsers)
    headers.append(
      'Set-Cookie',
      `sidekick_user_${config.appId}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=-1`,
    );
  }
  if (hasCookie(req, oldCookieName(config.appId))) {
    headers.append(
      'Set-Cookie',
      `${oldCookieName(config.appId)}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=-1`,
    );
  }
  return new Response(JSON.stringify({ ok: true }), { headers });
}

function errorResponse(status: number, message: string) {
  return new Response(JSON.stringify({ ok: false, error: message }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export const createSidekickRouteHandler = (
  config: CreateRouteHandlerConfig,
) => {
  return {
    POST: async (req: Request) => {
      let body: Partial<SidekickRouteHandlerBody>;
      try {
        body = await req.json();
      } catch {
        return errorResponse(400, 'Invalid JSON body');
      }

      if (!body.type) {
        return errorResponse(400, 'Missing "type" field');
      }

      if (body.appId !== config.appId) {
        return errorResponse(403, 'App ID mismatch');
      }

      switch (body.type) {
        case 'sync-user':
          return createUserSyncResponse(config, body.user ?? null, req);
        default:
          return errorResponse(400, `Unknown type: ${body.type}`);
      }
    },
  };
};
