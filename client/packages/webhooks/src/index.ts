import {
  SidekickAPIError,
  SidekickError,
  SidekickSchemaDef,
  SidekickUnknownSchema,
  ResolveAttrs,
  requireApiURI,
  version as coreVersion,
} from '@sidekickdb/core';

type Config<Schema extends SidekickSchemaDef<any, any, any>> = {
  appId?: string | null | undefined;
  adminToken?: string | null | undefined;
  token?: string | null | undefined;
  apiURI?: string | null | undefined;
  schema?: Schema | null | undefined;
  /**
   * Optional hook used by {@link WebhooksManager} to obtain the bearer token
   * for each management request. Lets callers (e.g. the platform SDK) wrap
   * the operation in token-refresh / retry logic.
   *
   * If omitted, the manager uses the static `adminToken`/`token` from this
   * config.
   */
  withAuth?: WithAuth;
};

type JsonFetch = (
  input: RequestInfo,
  init?: RequestInit | undefined,
) => Promise<any>;

/**
 * Runs a webhook management operation that needs a bearer token. The runner
 * is responsible for supplying the token, and may retry the operation with a
 * fresh token if the first attempt fails with an auth error.
 */
export type WithAuth = <T>(
  operation: (token: string) => Promise<T>,
) => Promise<T>;

export type WebhookBody = {
  payloadUrl: string;
  token: string;
};

export type WebhookEntity<
  Schema extends SidekickSchemaDef<any, any, any>,
  NamespaceName extends keyof Schema['entities'] & string,
> = { id: string } & ResolveAttrs<Schema['entities'], NamespaceName, false>;

export type WebhookPayloadRecord<
  Schema extends SidekickSchemaDef<any, any, any>,
> = {
  [NamespaceName in keyof Schema['entities'] & string]:
    | {
        namespace: NamespaceName;
        id: string;
        action: 'create';
        before: null;
        after: WebhookEntity<Schema, NamespaceName>;
        idempotencyKey: string;
      }
    | {
        namespace: NamespaceName;
        id: string;
        action: 'update';
        before: WebhookEntity<Schema, NamespaceName>;
        after: WebhookEntity<Schema, NamespaceName>;
        idempotencyKey: string;
      }
    | {
        namespace: NamespaceName;
        id: string;
        action: 'delete';
        before: WebhookEntity<Schema, NamespaceName>;
        after: null;
        idempotencyKey: string;
      };
}[keyof Schema['entities'] & string];

export type WebhookPayload<Schema extends SidekickSchemaDef<any, any, any>> = {
  data: WebhookPayloadRecord<Schema>[];
  idempotencyKey: string;
};

export type WebhookAction = 'create' | 'update' | 'delete';

/**
 * Whether the server will currently deliver events for a webhook.
 * `disabled` webhooks remain configured but no new events are queued.
 */
export type WebhookStatus = 'active' | 'disabled';

/**
 * Stage in the delivery lifecycle of a single webhook event.
 *
 * - `pending`: queued, not yet picked up for delivery
 * - `processing`: a sender is actively attempting delivery
 * - `success`: the receiver acknowledged with a 2xx response
 * - `error`: an attempt failed; another retry is scheduled
 * - `failed`: all retries exhausted; will not be retried automatically
 *   (use {@link WebhooksManager.resendEvent} to retry manually)
 */
export type WebhookEventStatus =
  | 'pending'
  | 'processing'
  | 'success'
  | 'error'
  | 'failed';

export type WebhookInfo = {
  /** Unique identifier for the webhook. */
  id: string;
  /** Where the server POSTs event payloads to. */
  sink: {
    /** HTTPS endpoint that the server POSTs to. */
    url: string;
  };
  /** The namespaces this webhook listens to. */
  namespaces: string[];
  /** Which write actions trigger delivery. */
  actions: WebhookAction[];
  /** Whether the webhook is currently delivering events. */
  status: WebhookStatus;
  /**
   * Human-readable reason the webhook is disabled. Set automatically when
   * the server disables the webhook (e.g. after repeated delivery failures) or
   * supplied by the caller via {@link WebhooksManager.disable}. `null` when
   * `status` is `'active'`.
   */
  disabledReason: string | null;
  /** When the webhook was created. */
  createdAt: Date;
  /** When the webhook's config was last changed. */
  updatedAt: Date;
};

/**
 * Record of a single HTTP delivery attempt for a webhook event.
 * Stored in attempt order (oldest first) on the event's `attempts` array.
 */
export type WebhookAttempt = {
  /** When the attempt started. */
  attemptAt: Date | null;
  /** Time from request start to response received (or error), in milliseconds. */
  durationMs: number | null;
  /** `true` if the receiver returned a 2xx response. */
  success: boolean | null;
  /** HTTP status code returned by the receiver, if a response was received. */
  statusCode: number | null;
  /**
   * First 256 bytes of the response body, for debugging. `null` if no
   * response was received (e.g. on a network error).
   */
  responseText: string | null;
  /**
   * Short tag classifying a delivery failure. One of `timeout`, `dns`,
   * `connect`, `tls`, `protocol`, `network`, or `unknown`. `null` on success.
   */
  errorType: string | null;
  /** Free-form description of the failure. `null` on success. */
  errorMessage: string | null;
};

export type WebhookEventInfo = {
  /**
   * The sequence number (ISN) — a stable, totally ordered identifier for the
   * event.
   */
  isn: string;
  /** Current stage in the delivery lifecycle. */
  status: WebhookEventStatus;
  /**
   * Per-attempt records, in attempt order (oldest first). `null` if the
   * event has not been attempted yet.
   */
  attempts: WebhookAttempt[] | null;
  /**
   * The next retry will not happen before this time. `null` once the event
   * reaches a terminal status (`success` or `failed`).
   */
  nextAttemptAfter: Date | null;
  /** When the event was queued. */
  createdAt: Date;
  /** When the event last transitioned status. */
  updatedAt: Date;
};

export type WebhookEventsPage = {
  /** The events on this page, newest first. */
  events: WebhookEventInfo[];
  pageInfo: {
    /** Cursor pointing to the first event on this page. */
    startCursor: string | null;
    /**
     * Cursor pointing to the last event on this page. Pass as
     * {@link WebhooksManager.listEvents}'s `after` option to fetch the next page.
     */
    endCursor: string | null;
    /** Whether more events are available after `endCursor`. */
    hasNextPage: boolean;
  };
};

export type CreateWebhookParams<
  Schema extends SidekickSchemaDef<any, any, any>,
> = {
  /**
   * HTTPS endpoint the server will POST events to. Must use the `https` scheme
   * and resolve to a public host.
   */
  url: string;
  /**
   * Namespaces the webhook will listen to. Must reference at least one entity
   * in the app's schema.
   */
  namespaces: (keyof Schema['entities'] & string)[];
  /** Write actions that should trigger delivery. Must contain at least one. */
  actions: WebhookAction[];
};

export type UpdateWebhookParams<
  Schema extends SidekickSchemaDef<any, any, any>,
> = {
  /** New delivery URL. Omit to leave unchanged. */
  url?: string;
  /** New set of namespaces. Omit to leave unchanged. */
  namespaces?: (keyof Schema['entities'] & string)[];
  /** New set of actions. Omit to leave unchanged. */
  actions?: WebhookAction[];
};

export type WebhookPayloadRecordFor<
  Schema extends SidekickSchemaDef<any, any, any>,
  NamespaceName extends keyof Schema['entities'] & string,
  Action extends WebhookAction,
> = Action extends 'create'
  ? {
      namespace: NamespaceName;
      id: string;
      action: 'create';
      before: null;
      after: WebhookEntity<Schema, NamespaceName>;
      idempotencyKey: string;
    }
  : Action extends 'update'
    ? {
        namespace: NamespaceName;
        id: string;
        action: 'update';
        before: WebhookEntity<Schema, NamespaceName>;
        after: WebhookEntity<Schema, NamespaceName>;
        idempotencyKey: string;
      }
    : Action extends 'delete'
      ? {
          namespace: NamespaceName;
          id: string;
          action: 'delete';
          before: WebhookEntity<Schema, NamespaceName>;
          after: null;
          idempotencyKey: string;
        }
      : never;

export type WebhookHandlerFn<
  Schema extends SidekickSchemaDef<any, any, any>,
  NamespaceName extends keyof Schema['entities'] & string,
  Action extends WebhookAction,
  Result = any,
> = (
  record: WebhookPayloadRecordFor<Schema, NamespaceName, Action>,
) => Result | Promise<Result>;

export type DefaultKey = '$default';

export type ResolveHandlerAction<Action> = Action extends DefaultKey
  ? WebhookAction
  : Action extends WebhookAction
    ? Action
    : never;

export type WebhookHandlers<Schema extends SidekickSchemaDef<any, any, any>> = {
  [NamespaceName in keyof Schema['entities'] & string]?: {
    [Action in WebhookAction | DefaultKey]?: WebhookHandlerFn<
      Schema,
      NamespaceName,
      ResolveHandlerAction<Action>,
      any
    >;
  };
} & {
  $default?: WebhookHandlerFn<
    Schema,
    keyof Schema['entities'] & string,
    WebhookAction,
    any
  >;
};

export type TypedHandlerEntry<
  Schema extends SidekickSchemaDef<any, any, any>,
  NamespaceName extends keyof Schema['entities'] & string,
  Action extends WebhookAction | DefaultKey,
> = {
  [N in NamespaceName]: {
    [A in Action]: WebhookHandlerFn<
      Schema,
      NamespaceName,
      ResolveHandlerAction<Action>,
      any
    >;
  };
};

export type TypedDefaultEntry<Schema extends SidekickSchemaDef<any, any, any>> =
  {
    $default: WebhookHandlerFn<
      Schema,
      keyof Schema['entities'] & string,
      WebhookAction,
      any
    >;
  };

export type WebhookHelpers<Schema extends SidekickSchemaDef<any, any, any>> = {
  typedHandlers: {
    (
      namespace: DefaultKey,
      handler: WebhookHandlerFn<
        Schema,
        keyof Schema['entities'] & string,
        WebhookAction,
        any
      >,
    ): TypedDefaultEntry<Schema>;
    <
      NamespaceName extends keyof Schema['entities'] & string,
      Action extends WebhookAction | DefaultKey,
    >(
      namespace: NamespaceName,
      action: Action,
      handler: WebhookHandlerFn<
        Schema,
        NamespaceName,
        ResolveHandlerAction<Action>,
        any
      >,
    ): TypedHandlerEntry<Schema, NamespaceName, Action>;
  };
  combineHandlers: (
    ...entries: Array<
      | TypedHandlerEntry<Schema, any, any>
      | TypedDefaultEntry<Schema>
      | WebhookHandlers<Schema>
    >
  ) => WebhookHandlers<Schema>;
};

// SidekickDB: only the local development key is pinned. Every other server's
// keys come from its own JWKS endpoint (fetchJwks).
// Null prototype: an apiURI such as `__proto__` finds nothing here.
const knownKeys: Record<string, { keys: any[] }> = Object.assign(
  Object.create(null),
  {
    'http://localhost:8888': {
      keys: [
        {
          kty: 'OKP',
          crv: 'Ed25519',
          alg: 'EdDSA',
          use: 'sig',
          kid: '503090235',
          x: 'qrSkwDaMITRMF9nOgpueqxgaAiuFmJperYE3mkyl8Ow',
        },
      ],
    },
  },
);

type ImportAlgorithm =
  | AlgorithmIdentifier
  | RsaHashedImportParams
  | EcKeyImportParams;

function inferWebCryptoAlg(jwk: any): ImportAlgorithm {
  if (jwk.kty === 'OKP' && jwk.crv === 'Ed25519') {
    return { name: 'Ed25519' };
  }

  if (jwk.kty === 'EC') {
    return { name: 'ECDSA', namedCurve: jwk.crv }; // e.g., P-256, P-384
  }

  if (jwk.kty === 'RSA') {
    // RSA keys often specify the exact hash in the 'alg' field (e.g., RS256)
    const hashMap: Record<string, string> = {
      RS256: 'SHA-256',
      RS384: 'SHA-384',
      RS512: 'SHA-512',
    };
    return {
      name: 'RSASSA-PKCS1-v1_5',
      hash: hashMap[jwk.alg] || 'SHA-256',
    };
  }

  throw new Error(
    `Unsupported JWK configuration: kty=${jwk.kty}, crv=${jwk.crv}`,
  );
}

async function importKey(
  jwk: any,
): Promise<{ alg: ImportAlgorithm; key: CryptoKey }> {
  const alg = inferWebCryptoAlg(jwk);
  const key = await crypto.subtle.importKey('jwk', jwk, alg, false, ['verify']);
  return { alg, key };
}

function verify(
  alg: ImportAlgorithm,
  key: CryptoKey,
  signature: BufferSource,
  message: BufferSource,
): Promise<boolean> {
  return crypto.subtle.verify(
    alg as AlgorithmIdentifier,
    key,
    signature,
    message,
  );
}

function hexToUint8Array(hexString: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(Math.ceil(hexString.length / 2));
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hexString.substring(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function parseSignatureHeader(h: string): {
  t: string;
  kid: string;
  v1: string;
} {
  let t: string | undefined, kid: string | undefined, v1: string | undefined;
  for (const part of h.split(',')) {
    const [k, v] = part.split('=');
    switch (k) {
      case 't': {
        t = v;
        break;
      }
      case 'kid': {
        kid = v;
        break;
      }
      case 'v1': {
        v1 = v;
        break;
      }
    }
  }

  const missingKeys: string[] = [];
  if (!t) {
    missingKeys.push('t');
  }
  if (!kid) {
    missingKeys.push('kid');
  }
  if (!v1) {
    missingKeys.push('v1');
  }

  if (missingKeys.length || !t || !kid || !v1) {
    throw new SidekickError('Invalid Sidekick-Signature header.', {
      header: h,
      missingKeys,
    });
  }

  return { t, kid, v1 };
}

// SidekickDB: `t` must be whole seconds in ASCII digits, as the server writes
// it, and within the tolerance in both directions.
function validateT(receivedAt: Date, t: string, tolerance: number): void {
  if (!/^[0-9]{1,12}$/.test(t)) {
    throw new SidekickError('Invalid timestamp in Sidekick-Signature header.', {
      t,
    });
  }
  const age = Math.floor(receivedAt.getTime() / 1000) - Number(t);
  if (age > tolerance) {
    throw new SidekickError('Webhook signature is too old', {
      tolerance,
      receivedAt,
      t,
    });
  }
  if (-age > tolerance) {
    throw new SidekickError('Webhook signature timestamp is in the future', {
      tolerance,
      receivedAt,
      t,
    });
  }
}

// We make this a global cache so that it will survive across
// restarts. It will only store valid signing keys from the server, and we don't
// create many of them, so the memory usage will be only 1 or 2 keys.
// SidekickDB: `jwk` and `confirmedAt` (monotonic ms, the start of the fetch
// whose key set listed this key) let keyOfKid recheck the key against the
// published set. A built-in key from knownKeys has no `confirmedAt`.
type CachedKey = {
  alg: ImportAlgorithm;
  key: CryptoKey;
  jwk: any;
  confirmedAt?: number;
};
// SidekickDB: keys are cached per apiURI, then by kid.
const keyCache = new Map<string, Map<string, CachedKey>>();

function cachedKey(apiURI: string, kid: string): CachedKey | undefined {
  return keyCache.get(apiURI)?.get(kid);
}
function setCachedKey(apiURI: string, kid: string, key: CachedKey) {
  let keys = keyCache.get(apiURI);
  if (!keys) {
    keys = new Map();
    keyCache.set(apiURI, keys);
  }
  keys.set(kid, key);
}
function dropCachedKey(apiURI: string, kid: string, key: CachedKey) {
  const keys = keyCache.get(apiURI);
  // Keeps a newer entry that another recheck stored meanwhile.
  if (keys?.get(kid) === key) {
    keys.delete(kid);
  }
}
const defaultTolerance = 300; // 5 minutes
const keyRecheckInterval = 10 * 60_000; // 10 minutes
const keyGracePeriod = 6 * 60 * 60_000; // 6 hours

// SidekickDB: JWKS lookups per apiURI for kids that are not cached. Times are
// monotonic ms.
// - `ok` is the last successful key set and when its fetch started. While it
//   is younger than jwksRefetchInterval it is the answer and no fetch starts.
// - `pending` is the latest fetch. A lookup waits for it, and for newer
//   fetches other lookups start, until jwksJoinTimeout after it began
//   waiting, and never longer than jwksLookupTimeout in total, its own
//   fetch included. A fetch that starts after the lookup began waiting gets its
//   full jwksJoinTimeout, once. A lookup starts its own fetch only when no
//   newer fetch has started since the one it waited for, so many waiters
//   start one fetch between them, and never after that one extra wait. It
//   gives up after two failed fetches. Failures are never reused.
// - `limit` allows jwksBurst fetch starts at once, then one every
//   jwksStartInterval: at most 10 in any 60 seconds.
type JwksSet = { at: number; keys: any[] };
type JwksState = {
  ok?: JwksSet;
  pending?: { at: number; keys: Promise<JwksSet> };
  limit: { fullAt: number; seen: number };
  // Set when a recheck of a cached key could not get a key set; cleared
  // by any successful fetch, and ignored once `recheckAt` (when the last
  // recheck started or failed) is recheckFailureMemory old.
  recheckFailing?: boolean;
  recheckAt?: number;
};
const jwksStates = new Map<string, JwksState>();
const jwksRefetchInterval = 60_000; // 1 minute
const jwksJoinTimeout = 5_000;
const jwksLookupTimeout = 10_000;
const jwksBurst = 3;
const jwksStartInterval = 8_000;
const recheckFailureMemory = 60_000;

function monotonicNow(): number {
  return globalThis.performance?.now?.() ?? Date.now();
}

// A clock that went backwards makes a time look expired, never fresh.
function isWithin(now: number, at: number, ms: number): boolean {
  return now >= at && now - at < ms;
}

// Takes one fetch start. `fullAt` is when the full burst is available
// again; a clock that went backwards makes it available now.
function takeFetchStart(limit: JwksState['limit'], now: number): boolean {
  if (now < limit.seen) {
    limit.fullAt = now;
  }
  limit.seen = now;
  const fullAt = Math.max(limit.fullAt, now);
  if (fullAt - now > (jwksBurst - 1) * jwksStartInterval) {
    return false;
  }
  limit.fullAt = fullAt + jwksStartInterval;
  return true;
}

// Settles with the result of `p`, or with nothing after `ms`.
function resultWithin<T>(
  p: Promise<T>,
  ms: number,
): Promise<{ value: T } | { error: unknown } | undefined> {
  let timer: any;
  const timeout = new Promise<undefined>((resolve) => {
    timer = setTimeout(resolve, ms);
  });
  return Promise.race([
    p.then(
      (value) => ({ value }),
      (error) => ({ error }),
    ),
    timeout,
  ]).finally(() => clearTimeout(timer));
}

function keysUnavailable(apiURI: string) {
  return new SidekickError('Could not fetch signing keys, try again later', {
    apiURI,
  });
}

function jwksState(apiURI: string): JwksState {
  let state = jwksStates.get(apiURI);
  if (!state) {
    state = { limit: { fullAt: -Infinity, seen: -Infinity } };
    jwksStates.set(apiURI, state);
  }
  return state;
}

// A recheck could not get a key set.
class KeySetUnavailable extends Error {}

function keyNotConfirmed(kid: string) {
  return new SidekickError(
    'Could not confirm the signing key, try again later',
    { kid },
  );
}

async function jwksKeys(
  apiURI: string,
  fetchJwks: () => Promise<any>,
): Promise<JwksSet> {
  const state = jwksState(apiURI);
  const fresh = () =>
    state.ok && isWithin(monotonicNow(), state.ok.at, jwksRefetchInterval)
      ? state.ok
      : undefined;

  const cached = fresh();
  if (cached) {
    return cached;
  }

  const waitStart = monotonicNow();
  let deadline = waitStart + jwksJoinTimeout;
  let extended = false;
  let joined: JwksState['pending'];
  let lastError: unknown;
  let failures = 0;
  for (;;) {
    const pending = state.pending;
    const now = monotonicNow();
    if (
      !pending ||
      pending === joined ||
      !isWithin(now, pending.at, jwksJoinTimeout)
    ) {
      if (extended) {
        throw lastError ?? keysUnavailable(apiURI);
      }
      break;
    }
    // Only a fetch that started after this lookup began waiting ends later.
    if (!extended && pending.at + jwksJoinTimeout > deadline) {
      extended = true;
      deadline = pending.at + jwksJoinTimeout;
    }
    if (!(now >= waitStart && now < deadline)) {
      throw keysUnavailable(apiURI);
    }
    joined = pending;
    lastError = undefined;
    const result = await resultWithin(
      pending.keys,
      Math.min(pending.at + jwksJoinTimeout, deadline) - now,
    );
    if (result && 'value' in result) {
      return result.value;
    }
    const keys = fresh();
    if (keys) {
      return keys;
    }
    if (result) {
      lastError = result.error;
      if (++failures >= 2) {
        throw result.error;
      }
    }
  }

  const at = monotonicNow();
  if (at < waitStart || !takeFetchStart(state.limit, at)) {
    throw keysUnavailable(apiURI);
  }
  const keys = fetchJwks().then((jwks) => {
    if (!Array.isArray(jwks?.keys)) {
      throw new SidekickError('The signing key set has no keys array', {
        apiURI,
      });
    }
    const set = { at, keys: jwks.keys };
    state.recheckFailing = false;
    if (!fresh() || at >= state.ok!.at) {
      state.ok = set;
    }
    return set;
  });
  keys.catch(() => {});
  state.pending = { at, keys };
  const result = await resultWithin(keys, waitStart + jwksLookupTimeout - at);
  if (result && 'value' in result) {
    return result.value;
  }
  // Another fetch may have succeeded while this one failed.
  const other = fresh();
  if (other) {
    return other;
  }
  throw result ? result.error : keysUnavailable(apiURI);
}

// SidekickDB: the public key material of two JWKs is the same.
function sameKey(a: any, b: any): boolean {
  return ['kty', 'crv', 'alg', 'x', 'y', 'n', 'e'].every((f) => a[f] === b[f]);
}

async function jsonReject(
  rejectFn: (err: SidekickAPIError) => any,
  res: Response,
) {
  const body = await res.text();
  try {
    const json = JSON.parse(body);
    return rejectFn(new SidekickAPIError({ status: res.status, body: json }));
  } catch (_e) {
    return rejectFn(
      new SidekickAPIError({
        status: res.status,
        body: { type: undefined, message: body },
      }),
    );
  }
}

const defaultJsonFetch: JsonFetch = async (input, init) => {
  const headers = {
    ...(init?.headers || {}),
    'Sidekick-Core-Version': coreVersion,
  };
  const res = await fetch(input, { ...init, headers });
  if (res.status === 200) {
    return res.json();
  }
  return jsonReject((x) => Promise.reject(x), res);
};

function parseDate(s: string | null | undefined): Date | null {
  return s ? new Date(s) : null;
}

function toWebhookInfo(raw: any): WebhookInfo {
  return {
    id: raw.id,
    sink: raw.sink,
    namespaces: raw.namespaces ?? [],
    actions: raw.actions,
    status: raw.status,
    disabledReason: raw.disabled_reason ?? null,
    createdAt: new Date(raw.created_at),
    updatedAt: new Date(raw.updated_at),
  };
}

function toWebhookAttempt(raw: any): WebhookAttempt {
  return {
    attemptAt: parseDate(raw['attempt-at']),
    durationMs: raw['duration-ms'] ?? null,
    success: raw['success?'] ?? null,
    statusCode: raw['status-code'] ?? null,
    responseText: raw['response-text'] ?? null,
    errorType: raw['error-type'] ?? null,
    errorMessage: raw['error-message'] ?? null,
  };
}

function toWebhookEventInfo(raw: any): WebhookEventInfo {
  return {
    isn: raw.isn,
    status: raw.status,
    attempts: raw.attempts ? raw.attempts.map(toWebhookAttempt) : null,
    nextAttemptAfter: parseDate(raw.next_attempt_after),
    createdAt: new Date(raw.created_at),
    updatedAt: new Date(raw.updated_at),
  };
}

export class WebhooksManager<Schema extends SidekickSchemaDef<any, any, any>> {
  #appId: string | null | undefined;
  #apiURI: string;
  #token: string | null | undefined;
  #withAuth: WithAuth | undefined;
  #jsonFetch: JsonFetch;

  constructor(opts: {
    appId: string | null | undefined;
    apiURI: string;
    token: string | null | undefined;
    withAuth?: WithAuth;
    jsonFetch: JsonFetch;
  }) {
    this.#appId = opts.appId;
    this.#apiURI = opts.apiURI;
    this.#token = opts.token;
    this.#withAuth = opts.withAuth;
    this.#jsonFetch = opts.jsonFetch;
  }

  #authedFetch(
    path: string,
    opts?: { method?: string; body?: unknown },
  ): Promise<any> {
    if (!this.#appId) {
      throw new SidekickError(
        'appId is required to manage webhooks. Pass it to the Webhooks constructor.',
      );
    }
    const run = (token: string) => {
      const init: RequestInit = {
        method: opts?.method,
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
        },
      };
      if (opts?.body !== undefined) {
        init.body = JSON.stringify(opts.body);
      }
      return this.#jsonFetch(`${this.#apiURI}${path}`, init);
    };
    if (this.#withAuth) {
      return this.#withAuth(run);
    }
    if (!this.#token) {
      throw new SidekickError(
        'A token is required to manage webhooks. Pass `adminToken` or `token` to the Webhooks constructor.',
      );
    }
    return run(this.#token);
  }

  /**
   * Returns every webhook configured on the app, newest first. Includes both
   * active and disabled webhooks.
   */
  async list(): Promise<WebhookInfo[]> {
    const res = await this.#authedFetch(`/dash/apps/${this.#appId}/webhooks`);
    return (res.webhooks || []).map(toWebhookInfo);
  }

  /**
   * Creates a new webhook. The webhook is created in the `active` state and
   * starts receiving matching events immediately.
   *
   * The server rejects the request if `url` is not an HTTPS URL pointing at a
   * public host, if `namespaces` doesn't reference any entity in the app's
   * schema, if `actions` is empty, or if the app has hit its webhook limit.
   *
   * An app may have at most **100 active webhooks** at a time; {@link delete}
   * a webhook to free up a slot before creating another.
   *
   * @example
   * const webhook = await db.webhooks.manager.create({
   *   url: 'https://example.com/sidekick',
   *   namespaces: ['posts', 'comments'],
   *   actions: ['create', 'update'],
   * });
   */
  async create(params: CreateWebhookParams<Schema>): Promise<WebhookInfo> {
    const res = await this.#authedFetch(`/dash/apps/${this.#appId}/webhooks`, {
      method: 'POST',
      body: params,
    });
    return toWebhookInfo(res.webhook);
  }

  /**
   * Updates a webhook's `url`, `namespaces`, and/or `actions`. Pass only the
   * fields you want to change; omitted fields keep their current value.
   *
   * Does not affect the webhook's status — use {@link enable} or
   * {@link disable} for that.
   */
  async update(
    webhookId: string,
    params: UpdateWebhookParams<Schema>,
  ): Promise<WebhookInfo> {
    const res = await this.#authedFetch(
      `/dash/apps/${this.#appId}/webhooks/${webhookId}`,
      { method: 'POST', body: params },
    );
    return toWebhookInfo(res.webhook);
  }

  /**
   * Deletes a webhook. No further events will be queued for it. Returns the
   * webhook as it looked just before deletion.
   */
  async delete(webhookId: string): Promise<WebhookInfo> {
    const res = await this.#authedFetch(
      `/dash/apps/${this.#appId}/webhooks/${webhookId}`,
      { method: 'DELETE' },
    );
    return toWebhookInfo(res.webhook);
  }

  /**
   * Re-enables a disabled webhook. Clears `disabledReason` and resumes
   * delivery for new events. Has no effect if the webhook is already active.
   *
   * Events that occurred while the webhook was disabled are not retroactively
   * delivered.
   */
  async enable(webhookId: string): Promise<WebhookInfo> {
    const res = await this.#authedFetch(
      `/dash/apps/${this.#appId}/webhooks/${webhookId}/enable`,
      { method: 'POST', body: {} },
    );
    return toWebhookInfo(res.webhook);
  }

  /**
   * Disables a webhook. No new events will be queued until it is re-enabled
   * via {@link enable}. In-flight events already being processed will still
   * complete.
   *
   * @param opts.reason  Optional human-readable note stored on the webhook
   *                     and surfaced in the dashboard.
   */
  async disable(
    webhookId: string,
    opts?: { reason?: string | null | undefined } | null | undefined,
  ): Promise<WebhookInfo> {
    const body = opts?.reason ? { reason: opts.reason } : {};
    const res = await this.#authedFetch(
      `/dash/apps/${this.#appId}/webhooks/${webhookId}/disable`,
      { method: 'POST', body },
    );
    return toWebhookInfo(res.webhook);
  }

  /**
   * Returns a page of events for a webhook, newest first.
   *
   * Events are retained for ~60 days. To paginate, pass the previous page's
   * `pageInfo.endCursor` as `opts.after`; stop when `pageInfo.hasNextPage`
   * is `false`.
   */
  async listEvents(
    webhookId: string,
    opts?: { after?: string | null | undefined } | null | undefined,
  ): Promise<WebhookEventsPage> {
    const qs = opts?.after ? `?after=${encodeURIComponent(opts.after)}` : '';
    const res = await this.#authedFetch(
      `/dash/apps/${this.#appId}/webhooks/${webhookId}/events${qs}`,
    );
    return {
      events: (res.events || []).map(toWebhookEventInfo),
      pageInfo: {
        startCursor: res.pageInfo?.startCursor ?? null,
        endCursor: res.pageInfo?.endCursor ?? null,
        hasNextPage: !!res.pageInfo?.hasNextPage,
      },
    };
  }

  /**
   * Fetches a single webhook event by its `isn`.
   */
  async getEvent(webhookId: string, isn: string): Promise<WebhookEventInfo> {
    const res = await this.#authedFetch(
      `/dash/apps/${this.#appId}/webhooks/${webhookId}/events/${isn}`,
    );
    return toWebhookEventInfo(res.event);
  }

  /** Returns the full payload for an event. */
  async getPayload(
    webhookId: string,
    isn: string,
  ): Promise<WebhookPayload<Schema>> {
    return this.#authedFetch(
      `/webhooks/payload/${this.#appId}/${webhookId}/${isn}`,
    );
  }

  /**
   * Re-queues an event for delivery, regardless of its current status. Use
   * this to retry a `failed` event or force a redelivery of a `success` one.
   *
   * The server rate-limits resends; if the event was queued or resent very
   * recently the call will fail with a validation error asking you to try
   * again in about a minute.
   */
  async resendEvent(webhookId: string, isn: string): Promise<WebhookEventInfo> {
    const res = await this.#authedFetch(
      `/dash/apps/${this.#appId}/webhooks/${webhookId}/events/${isn}`,
      { method: 'POST', body: {} },
    );
    return toWebhookEventInfo(res.event);
  }
}

/**
 * Verify incoming webhook requests from the server, dispatch their records to
 * typed handlers, and manage webhook subscriptions (via {@link manager}).
 *
 * Usually accessed as `db.webhooks` on the admin or platform SDK rather than
 * constructed directly.
 */
export class Webhooks<Schema extends SidekickSchemaDef<any, any, any>> {
  /** App this instance is bound to. */
  appId: string | null | undefined;
  /** Schema used to type webhook payloads and handler records. */
  schema: Schema | null | undefined;
  #token: string | null | undefined;
  /** Base URL for the SidekickDB API. */
  apiURI: string;
  #jsonFetch: JsonFetch;
  /** Manage webhook subscriptions and inspect delivery events. */
  manager: WebhooksManager<Schema>;

  /**
   * Schema-bound helpers for building typed handler maps.
   *
   * - `typedHandlers(namespace, action, handler)` builds a single typed entry.
   *   Pass `'$default'` for `namespace` to register a catch-all handler.
   * - `combineHandlers(...entries)` merges entries into a
   *   {@link WebhookHandlers} object suitable for {@link processPayload} and
   *   {@link processRequest}.
   *
   * If you already have a {@link Webhooks} instance, prefer the instance
   * form (`db.webhooks.helpers()`) — it infers `Schema` automatically.
   *
   * @example
   * const { typedHandlers, combineHandlers } = Webhooks.helpers<typeof schema>();
   * const handlers = combineHandlers(
   *   typedHandlers('posts', 'create', (record) => { ... }),
   *   typedHandlers('comments', '$default', (record) => { ... }),
   *   typedHandlers('$default', (record) => { ... }),
   * );
   */
  static helpers<
    Schema extends SidekickSchemaDef<any, any, any> = SidekickUnknownSchema,
  >(): WebhookHelpers<Schema> {
    function typedHandlers(...args: any[]): any {
      if (args.length === 2) {
        return { $default: args[1] };
      }
      const [namespace, action, handler] = args;
      return { [namespace]: { [action]: handler } };
    }
    function combineHandlers(...entries: any[]): any {
      const result: any = {};
      for (const entry of entries) {
        for (const key of Object.keys(entry)) {
          if (key === '$default') {
            result.$default = entry.$default;
          } else {
            result[key] = { ...result[key], ...entry[key] };
          }
        }
      }
      return result;
    }
    return {
      typedHandlers: typedHandlers as any,
      combineHandlers: combineHandlers as any,
    };
  }

  /**
   * Instance form of {@link Webhooks.helpers} that infers `Schema` from this
   * instance — no `<typeof schema>` type argument required.
   *
   * @example
   * const { typedHandlers, combineHandlers } = db.webhooks.helpers();
   */
  helpers(): WebhookHelpers<Schema> {
    return Webhooks.helpers<Schema>();
  }

  constructor(config: Config<Schema>, jsonFetch?: JsonFetch) {
    this.appId = config.appId;
    this.schema = config.schema;

    this.#token = config.adminToken || config.token;
    this.apiURI = requireApiURI(config.apiURI, { target: 'new Webhooks()' });
    this.#jsonFetch = jsonFetch || defaultJsonFetch;
    this.manager = new WebhooksManager<Schema>({
      appId: this.appId,
      apiURI: this.apiURI,
      token: this.#token,
      withAuth: config.withAuth,
      jsonFetch: this.#jsonFetch,
    });
  }

  /** Fetches the server's JWK set for verifying webhook signatures. */
  async fetchJwks() {
    const resp = await this.#jsonFetch(
      `${this.apiURI}/.well-known/webhooks/jwks.json`,
    );
    return resp;
  }

  // SidekickDB: checks a cached key against a key set at most a minute old.
  // The same key stays and is confirmed again; different key material
  // under the kid replaces it; a kid the set does not list is dropped.
  async #recheck(kid: string, cached: CachedKey): Promise<CachedKey> {
    const state = jwksState(this.apiURI);
    state.recheckAt = monotonicNow();
    let set: JwksSet;
    try {
      set = await jwksKeys(this.apiURI, () => this.fetchJwks());
    } catch (e) {
      state.recheckFailing = true;
      state.recheckAt = monotonicNow();
      throw new KeySetUnavailable();
    }
    const published = set.keys.find((k: any) => k?.kid === kid);
    if (published && sameKey(published, cached.jwk)) {
      cached.confirmedAt = set.at;
      return cached;
    }
    dropCachedKey(this.apiURI, kid, cached);
    if (!published) {
      throw new SidekickError('Signing key is no longer published', { kid });
    }
    const res = {
      ...(await importKey(published)),
      jwk: published,
      confirmedAt: set.at,
    };
    setCachedKey(this.apiURI, kid, res);
    return res;
  }

  /**
   * Resolves a `kid` to an imported {@link CryptoKey}, hitting a
   * process-wide cache on repeat calls. Falls back to {@link fetchJwks} if
   * the key isn't already known. A key set fetched successfully in the last
   * minute is reused instead of fetching again. A cached key is checked
   * against the published key set again 10 minutes after it was last
   * confirmed, and rejected once the server no longer publishes it.
   */
  async keyOfKid(
    kid: string,
  ): Promise<{ alg: ImportAlgorithm; key: CryptoKey }> {
    const cached = cachedKey(this.apiURI, kid);
    // SidekickDB: a cached key is rechecked against the published key set
    // 10 minutes after it was last confirmed. If the set cannot be fetched
    // it keeps working until 6 hours after that confirmation.
    if (
      cached &&
      (cached.confirmedAt === undefined ||
        isWithin(monotonicNow(), cached.confirmedAt, keyRecheckInterval))
    ) {
      return cached;
    }
    if (cached) {
      const state = jwksState(this.apiURI);
      const now = monotonicNow();
      const inGrace = () =>
        isWithin(monotonicNow(), cached.confirmedAt!, keyGracePeriod);
      // After a failed recheck, a delivery inside the grace period does not
      // wait: the key is served and a recheck runs in the background, at
      // most once per jwksStartInterval, until one gets a key set.
      const failing =
        state.recheckFailing &&
        isWithin(now, state.recheckAt!, recheckFailureMemory);
      const recheckDue =
        !failing || !isWithin(now, state.recheckAt!, jwksStartInterval);
      if (failing && inGrace()) {
        if (recheckDue) {
          this.#recheck(kid, cached).catch(() => {});
        }
        return cached;
      }
      if (!recheckDue) {
        throw keyNotConfirmed(kid);
      }
      try {
        return await this.#recheck(kid, cached);
      } catch (e) {
        if (!(e instanceof KeySetUnavailable)) {
          throw e;
        }
        if (inGrace()) {
          return cached;
        }
        throw keyNotConfirmed(kid);
      }
    }

    // SidekickDB: fetches go through jwksKeys, which limits them.
    const pinned = knownKeys[this.apiURI]?.keys.find((k: any) => k.kid === kid);
    const set = pinned
      ? undefined
      : await jwksKeys(this.apiURI, () => this.fetchJwks());
    const jwk = pinned || set!.keys.find((k: any) => k?.kid === kid);

    if (!jwk) {
      throw new SidekickError('Could not find matching signing key', { kid });
    }

    const res = { ...(await importKey(jwk)), jwk, confirmedAt: set?.at };
    setCachedKey(this.apiURI, kid, res);
    return res;
  }

  /**
   * Verifies a `Sidekick-Signature` header against a body and returns the
   * parsed {@link WebhookBody} (containing the `payloadUrl` and a JWT
   * `token` for fetching the records).
   *
   * Throws if `opts.tolerance` is not a finite number of 0 or more, the
   * signature doesn't validate, its timestamp is not whole
   * seconds or is more than `opts.tolerance` (default 300 seconds) before or
   * after `receivedAt`, or the body doesn't decode to the expected shape.
   *
   * @param body  Either the raw body string, or a function returning it.
   *              Use a function to defer reading the body until after the
   *              header has been parsed.
   */
  async validate(
    signatureHeader: string,
    body: string | (() => Promise<string>),
    opts?:
      | {
          receivedAt?: Date | null | undefined;
          tolerance?: number | null | undefined;
        }
      | null
      | undefined,
  ): Promise<WebhookBody> {
    const tolerance = opts?.tolerance ?? defaultTolerance;
    // SidekickDB: the time checks need a finite tolerance of 0 or more.
    if (
      typeof tolerance !== 'number' ||
      !Number.isFinite(tolerance) ||
      tolerance < 0
    ) {
      throw new SidekickError(
        'Invalid tolerance option: expected a finite number of seconds, 0 or more',
        { tolerance },
      );
    }
    // SidekickDB: receivedAt must be a valid Date; absent means now.
    const receivedAt = opts?.receivedAt ?? new Date();
    if (
      !(receivedAt instanceof Date) ||
      !Number.isFinite(receivedAt.getTime())
    ) {
      throw new SidekickError(
        'Invalid receivedAt option: expected a valid Date',
        {
          receivedAt,
        },
      );
    }
    const { t, kid, v1 } = parseSignatureHeader(signatureHeader);
    validateT(receivedAt, t, tolerance);

    const { alg, key } = await this.keyOfKid(kid);
    const bodyText = typeof body === 'function' ? await body() : body;

    const message = new TextEncoder().encode(`${t}.${bodyText}`);

    const verified = await verify(alg, key, hexToUint8Array(v1), message);

    if (!verified) {
      throw new SidekickError('Sidekick Signature did not validate', {
        header: signatureHeader,
      });
    }

    const res = JSON.parse(bodyText);
    if (
      typeof res !== 'object' ||
      typeof res.payloadUrl !== 'string' ||
      typeof res.token !== 'string'
    ) {
      throw new SidekickError(
        'Invalid webhook body, expected an object with payloadUrl and token fields',
        { body: res },
      );
    }
    return res;
  }

  /**
   * Pulls the `Sidekick-Signature` header and body from a `Request` and
   * delegates to {@link validate}. Throws if the header is missing.
   */
  async validateRequest(
    req: Request,
    opts?:
      | {
          tolerance?: number | null | undefined;
          receivedAt?: Date | null | undefined;
        }
      | null
      | undefined,
  ): Promise<WebhookBody> {
    const signatureHeader = req.headers.get('sidekick-signature');
    if (!signatureHeader) {
      throw new SidekickError('Request is missing Sidekick-Signature header');
    }
    return this.validate(signatureHeader, () => req.text(), opts);
  }

  /**
   * Fetches the records and `idempotencyKey` for a validated
   * {@link WebhookBody}, authenticating with the JWT `token` it carries.
   */
  fetchPayloads({
    payloadUrl,
    token,
  }: WebhookBody): Promise<WebhookPayload<Schema>> {
    return this.#jsonFetch(payloadUrl, {
      headers: { Authorization: `Bearer ${token}`, accept: 'application/json' },
    });
  }

  /**
   * Dispatches each record in `payload` to its matching handler in
   * `handlers`. Resolution order per record: exact `namespace` + `action` →
   * `namespace`'s `$default` → top-level `$default`. Records with no matching
   * handler are skipped.
   *
   * Handlers run concurrently. If any handler rejects, the call rejects so
   * the caller (e.g. {@link processRequest}) can return a non-2xx response
   * and let the server retry the event.
   */
  async processPayload(
    handlers: WebhookHandlers<Schema>,
    payload: WebhookPayload<Schema>,
  ): Promise<void> {
    const results: any[] = [];
    for (const record of payload.data) {
      const { namespace, action } = record;
      const handler =
        handlers?.[namespace]?.[action] ||
        handlers?.[namespace]?.$default ||
        handlers?.$default;
      if (handler) {
        // We need the as any here because typescript
        // has trouble correlating the handler to the
        // record namespace and action
        results.push(handler(record as any));
      }
    }
    await Promise.all(results);
  }

  /**
   * The one-liner for handling webhooks. Hand it your handlers and the
   * incoming `Request` — it verifies the signature, fetches the records, and
   * dispatches each one to your code.
   *
   * Async handlers are executed in parallel, the return promise will resolve once
   * all handlers complete and will reject if any of the handlers fails.
   *
   * @example
   * const { typedHandlers, combineHandlers } = db.webhooks.helpers();
   *
   * const handlers = combineHandlers(
   *   typedHandlers('posts', 'create', async (record) => {
   *     await sendNewPostEmail(record.after);
   *   }),
   *   typedHandlers('$default', (record) => {
   *     console.log('webhook event', record);
   *   }),
   * );
   *
   * export async function POST(req: Request) {
   *   await db.webhooks.processRequest(handlers, req);
   *   return new Response('ok');
   * }
   */
  async processRequest(
    handlers: WebhookHandlers<Schema>,
    req: Request,
    opts?:
      | {
          tolerance?: number | null | undefined;
          receivedAt?: Date | null | undefined;
        }
      | null
      | undefined,
  ): Promise<void> {
    const body = await this.validateRequest(req, opts);
    const payload = await this.fetchPayloads(body);
    await this.processPayload(handlers, payload);
  }

  /**
   * Adapter for frameworks that hand you a Node-style `http.IncomingMessage`
   * (Next.js Pages Router, Express, Koa, etc.) instead of a Web `Request`.
   * Wraps the request in a Web `Request` and delegates to
   * {@link processRequest}. You still send the HTTP response yourself.
   *
   * The raw body is required for signature verification. The adapter picks
   * it up from one of:
   *
   * - `req.body` if it's a `Buffer` or `Uint8Array` (set by middleware like
   *   `express.raw({ type: 'application/json' })`)
   * - `req.body` if it's a string (set by middleware like `express.text()`)
   * - otherwise the unconsumed request stream
   *
   * Don't use a JSON body parser on this route — `express.json()` and
   * `bodyParser: true` in Next.js both parse the body into an object,
   * destroying the raw bytes the signature was computed over.
   *
   * @example
   * // Next.js Pages Router (`pages/api/webhooks.ts`)
   * import type { NextApiRequest, NextApiResponse } from 'next';
   *
   * export const config = { api: { bodyParser: false } };
   *
   * const { typedHandlers, combineHandlers } = db.webhooks.helpers();
   *
   * const handlers = combineHandlers(
   *   typedHandlers('posts', 'create', async (record) => {
   *     await sendNewPostEmail(record.after);
   *   }),
   *   typedHandlers('$default', (record) => {
   *     console.log('unhandled record', record);
   *   }),
   * );
   *
   * export default async function handler(
   *   req: NextApiRequest,
   *   res: NextApiResponse,
   * ) {
   *   try {
   *     await db.webhooks.processNodeRequest(handlers, req);
   *     res.status(200).end();
   *   } catch (e) {
   *     res.status(400).json({ error: String(e) });
   *   }
   * }
   *
   * @example
   * // Express — skip the JSON body parser on the webhook route and use
   * // `express.raw()` so `req.body` arrives as a Buffer.
   * import express from 'express';
   *
   * const app = express();
   *
   * app.use((req, res, next) => {
   *   if (req.originalUrl === '/webhooks/sidekick') return next();
   *   express.json()(req, res, next);
   * });
   *
   * app.post(
   *   '/webhooks/sidekick',
   *   express.raw({ type: 'application/json' }),
   *   async (req, res) => {
   *     try {
   *       await db.webhooks.processNodeRequest(handlers, req);
   *       res.status(200).end();
   *     } catch (e) {
   *       res.status(400).json({ error: String(e) });
   *     }
   *   },
   * );
   *
   * @example
   * // Koa — `ctx.req` is the raw IncomingMessage. If `koa-bodyparser` (or
   * // similar) runs on this route it consumes the stream, so either skip it
   * // here or pull the raw body yourself and shim it onto the request:
   * import Koa from 'koa';
   * import Router from '@koa/router';
   * import rawBody from 'raw-body';
   *
   * const router = new Router();
   *
   * router.post('/webhooks/sidekick', async (ctx) => {
   *   try {
   *     await db.webhooks.processNodeRequest(handlers, ctx.req, {
   *       body: rawBody(ctx.req), // adapter awaits the Promise
   *     });
   *     ctx.status = 200;
   *   } catch (e) {
   *     ctx.status = 400;
   *     ctx.body = { error: String(e) };
   *   }
   * });
   *
   * @example
   * // NestJS (Express adapter). With `rawBody: true` on the factory, Nest
   * // populates `req.rawBody` itself — just pass `req`.
   * import { Controller, Post, Req, HttpCode } from '@nestjs/common';
   * import type { Request } from 'express';
   *
   * @Controller('webhooks')
   * export class WebhooksController {
   *   @Post('sidekick')
   *   @HttpCode(200)
   *   async handle(@Req() req: Request) {
   *     await db.webhooks.processNodeRequest(handlers, req);
   *   }
   * }
   *
   * // (Pair with `NestFactory.create(AppModule, { rawBody: true })` in main.ts.)
   */
  async processNodeRequest(
    handlers: WebhookHandlers<Schema>,
    req: {
      url?: string;
      method?: string;
      headers: Record<string, string | string[] | undefined>;
      body?: unknown;
      rawBody?: unknown;
      [Symbol.asyncIterator]?: () => AsyncIterableIterator<Uint8Array | string>;
    },
    opts?:
      | {
          /**
           * Raw body to use instead of reading from `req`. Useful for
           * frameworks that hand you the body separately from the request
           * object (e.g. NestJS `@RawBody()`, Koa with `raw-body`).
           * Accepts a `Buffer` / `Uint8Array`, a string, or a Promise of
           * either.
           */
          body?: unknown;
          tolerance?: number | null | undefined;
          receivedAt?: Date | null | undefined;
        }
      | null
      | undefined,
  ): Promise<void> {
    let rawBody: string;
    let bodyWasReserialized = false;
    // Priority: an explicit `opts.body`, then `req.rawBody` (set by
    // middleware like Firebase Functions or body-parser's `verify` hook),
    // then `req.body`, then the unconsumed request stream.
    let bodyValue: unknown = opts?.body ?? req.rawBody ?? req.body;
    // Allow callers to pass a Promise (e.g. the result of `raw-body(ctx.req)`
    // in Koa) without having to await first.
    if (
      bodyValue != null &&
      typeof (bodyValue as { then?: unknown }).then === 'function'
    ) {
      bodyValue = await (bodyValue as PromiseLike<unknown>);
    }
    if (typeof bodyValue === 'string') {
      rawBody = bodyValue;
    } else if (bodyValue instanceof Uint8Array) {
      rawBody = new TextDecoder('utf-8').decode(bodyValue);
    } else if (bodyValue != null && typeof bodyValue === 'object') {
      // A JSON parser middleware (e.g. `express.json()`) has consumed the
      // stream and handed us a parsed object. Re-serialize and try anyway —
      // for SidekickDB's webhook body shape this typically round-trips to the
      // bytes the server signed. If it doesn't, we surface a targeted error
      // below.
      try {
        rawBody = JSON.stringify(bodyValue);
        bodyWasReserialized = true;
      } catch {
        throw new SidekickError(
          'Webhook request body has already been parsed and could not be re-serialized. Configure this route to receive the raw request body instead of parsed JSON.',
        );
      }
    } else if (req[Symbol.asyncIterator]) {
      const encoder = new TextEncoder();
      const chunks: Uint8Array[] = [];
      for await (const chunk of req as AsyncIterable<Uint8Array | string>) {
        chunks.push(typeof chunk === 'string' ? encoder.encode(chunk) : chunk);
      }
      let total = 0;
      for (const c of chunks) total += c.byteLength;
      const buf = new Uint8Array(total);
      let offset = 0;
      for (const c of chunks) {
        buf.set(c, offset);
        offset += c.byteLength;
      }
      rawBody = new TextDecoder('utf-8').decode(buf);
    } else {
      throw new SidekickError(
        'Could not read the webhook request body. Pass a Node IncomingMessage with an unconsumed stream, or set `req.body` to the raw bytes (Buffer/Uint8Array) or string.',
      );
    }

    const host =
      typeof req.headers.host === 'string' ? req.headers.host : 'localhost';
    const url = new URL(req.url ?? '/', `https://${host}`);
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (typeof v === 'string') headers.set(k, v);
      else if (Array.isArray(v)) headers.set(k, v.join(', '));
    }
    const webReq = new Request(url, {
      method: req.method ?? 'POST',
      headers,
      body: rawBody,
    });
    try {
      await this.processRequest(handlers, webReq, opts);
    } catch (e) {
      if (
        bodyWasReserialized &&
        e instanceof SidekickError &&
        e.message === 'Sidekick Signature did not validate'
      ) {
        throw new SidekickError(
          'Webhook signature did not validate. The request body was re-serialized from a parsed JSON object, which can produce different bytes than the server signed. Configure this route to receive the raw request body instead of parsed JSON.',
          { hint: e.hint },
        );
      }
      throw e;
    }
  }
}
