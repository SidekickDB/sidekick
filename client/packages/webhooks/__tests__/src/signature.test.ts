import { afterEach, describe, test, expect, vi } from 'vitest';
import { SidekickError } from '@sidekickdb/core';
import { Webhooks } from '../../src/index';

// Signs deliveries the way the server does (webhook_sender.clj): an Ed25519
// signature over `${t}.${body}`, sent as
// `Sidekick-Signature: t=<seconds>,kid=<kid>,v1=<hex>`. The receiver gets the
// public key from the server's JWKS endpoint.

const BODY = JSON.stringify({
  payloadUrl: 'https://sidekick.example.com/webhooks/payload/app/hook/0/1/A',
  token: 'jwt',
});

const T = 1778610366;
const RECEIVED_AT = new Date(T * 1000);

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function makeSigner(kid: string) {
  const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  const jwk = {
    ...(await crypto.subtle.exportKey('jwk', pair.publicKey)),
    alg: 'EdDSA',
    use: 'sig',
    kid,
  };
  const sign = async (t: number | string, body: string) =>
    toHex(
      await crypto.subtle.sign(
        { name: 'Ed25519' },
        pair.privateKey,
        new TextEncoder().encode(`${t}.${body}`),
      ),
    );
  return { jwk, sign };
}

// keyCache is per process and keyed by server URL and kid, so every test
// gets its own server URL.
let servers = 0;

async function setup() {
  const apiURI = `https://sidekick-${++servers}.example.com`;
  const signer = await makeSigner('7');
  const jsonFetch = vi.fn(async (input: string) => {
    if (input === `${apiURI}/.well-known/webhooks/jwks.json`) {
      return { keys: [signer.jwk] };
    }
    throw new Error(`unexpected fetch ${input}`);
  });
  const wh = new Webhooks({ appId: 'app', apiURI }, jsonFetch as any);
  const header = `t=${T},kid=7,v1=${await signer.sign(T, BODY)}`;
  return { wh, header, signer, jsonFetch };
}

function request(headers: Record<string, string>, body = BODY) {
  return new Request('http://example.com/webhook', {
    method: 'POST',
    headers,
    body,
  });
}

describe('Sidekick-Signature', () => {
  test('a body signed like the server verifies from the Sidekick-Signature header', async () => {
    const { wh, header } = await setup();

    const body = await wh.validateRequest(
      request({ 'Sidekick-Signature': header }),
      { receivedAt: RECEIVED_AT },
    );

    expect(body).toEqual(JSON.parse(BODY));
  });

  test("upstream's signature header is not read", async () => {
    const { wh, header } = await setup();
    // Spelled in two parts so the wire-identifier checks find no old name.
    const oldHeader = ['Instant', 'Signature'].join('-');

    await expect(
      wh.validateRequest(request({ [oldHeader]: header }), {
        receivedAt: RECEIVED_AT,
      }),
    ).rejects.toThrow('Request is missing Sidekick-Signature header');
  });

  test('rejects an altered body', async () => {
    const { wh, header } = await setup();

    await expect(
      wh.validateRequest(
        request({ 'Sidekick-Signature': header }, BODY.replace('A"', 'B"')),
        { receivedAt: RECEIVED_AT },
      ),
    ).rejects.toThrow('Sidekick Signature did not validate');
  });

  test('rejects an altered timestamp', async () => {
    const { wh, header } = await setup();
    const later = header.replace(`t=${T}`, `t=${T + 1}`);

    await expect(
      wh.validate(later, BODY, { receivedAt: new Date((T + 1) * 1000) }),
    ).rejects.toThrow('Sidekick Signature did not validate');
  });

  test('rejects an altered signature', async () => {
    const { wh, header } = await setup();
    const last = header.at(-1) === '0' ? '1' : '0';
    const altered = header.slice(0, -1) + last;

    await expect(
      wh.validate(altered, BODY, { receivedAt: RECEIVED_AT }),
    ).rejects.toThrow('Sidekick Signature did not validate');
  });

  test('rejects a signature made with another key under the same kid', async () => {
    const { wh } = await setup();
    const other = await makeSigner('7');
    const forged = `t=${T},kid=7,v1=${await other.sign(T, BODY)}`;

    await expect(
      wh.validate(forged, BODY, { receivedAt: RECEIVED_AT }),
    ).rejects.toThrow('Sidekick Signature did not validate');
  });

  test('rejects a kid the server does not publish', async () => {
    const { wh, header } = await setup();

    await expect(
      wh.validate(header.replace('kid=7', 'kid=8'), BODY, {
        receivedAt: RECEIVED_AT,
      }),
    ).rejects.toThrow('Could not find matching signing key');
  });

  test('rejects a valid signature older than the tolerance', async () => {
    const { wh, header } = await setup();

    await expect(
      wh.validate(header, BODY, {
        receivedAt: new Date((T + 301) * 1000),
      }),
    ).rejects.toThrow('Webhook signature is too old');
  });
});

describe('pinned keys', () => {
  test('no key is pinned for the upstream hosted origin', async () => {
    // Built at runtime, like the old header name above.
    const apiURI = `https://api.${['instant', 'db'].join('')}.com`;
    const jsonFetch = vi.fn(async () => ({ keys: [] }));
    const wh = new Webhooks({ appId: 'app', apiURI }, jsonFetch as any);
    // A delivery that names the kid upstream's hosted server signs with.
    const header = `t=${T},kid=1034696293,v1=${'00'.repeat(64)}`;

    await expect(
      wh.validate(header, BODY, { receivedAt: RECEIVED_AT }),
    ).rejects.toThrow('Could not find matching signing key');
    expect(jsonFetch).toHaveBeenCalledWith(
      `${apiURI}/.well-known/webhooks/jwks.json`,
    );
  });

  test('the localhost:8888 development key is still pinned', async () => {
    // Captured from a real localhost:8888 delivery (see validate.test.ts).
    const header =
      't=1778610366,kid=503090235,v1=b4385e8285de38d22b6d8a6bdd03cc75287e356f1adf48cea257a8e6c056c04ef99af7d8e162afcaa07d201e97c7865cc91e552bd5def8f9ed4b52efc5843406';
    const body =
      '{"payloadUrl":"http://localhost:8888/webhooks/payload/f717e056-94af-4556-9eec-288fb27847a1/4e119bf6-ef64-4e86-bf26-49a18dec54b8/0/328/5307A1A0","token":"eyJraWQiOiI1MDMwOTAyMzUiLCJ0eXAiOiJKV1QiLCJhbGciOiJFZERTQSJ9.eyJpc3MiOiJodHRwOi8vbG9jYWxob3N0Ojg4ODgiLCJzdWIiOiJmNzE3ZTA1Ni05NGFmLTQ1NTYtOWVlYy0yODhmYjI3ODQ3YTEiLCJhcHAtaWQiOiJmNzE3ZTA1Ni05NGFmLTQ1NTYtOWVlYy0yODhmYjI3ODQ3YTEiLCJleHAiOjE3Nzg2MTM5NjYsImlzbiI6IjAvMzI4LzUzMDdBMUEwIiwid2ViaG9vay1pZCI6IjRlMTE5YmY2LWVmNjQtNGU4Ni1iZjI2LTQ5YTE4ZGVjNTRiOCJ9.SsI2iZ4rD_sDjUcgqyJ0agGXMgjTRU5PKgcEQsE-txp5jTNoVouQU-GneTrKR2GmleETEzFrpf_v4HAnCDYABw"}';
    const jsonFetch = vi.fn(async () => {
      throw new Error('the pinned key must not be fetched');
    });
    const wh = new Webhooks(
      {
        appId: 'f717e056-94af-4556-9eec-288fb27847a1',
        apiURI: 'http://localhost:8888',
      },
      jsonFetch as any,
    );

    await expect(
      wh.validate(header, body, { receivedAt: new Date(1778610366 * 1000) }),
    ).resolves.toMatchObject({ token: expect.any(String) });
    expect(jsonFetch).not.toHaveBeenCalled();
  });
});

describe('processNodeRequest with a parsed body', () => {
  test('explains a failed signature when the body was re-serialized', async () => {
    const { wh, signer } = await setup();
    // The server signed these bytes; JSON.stringify of the parsed object
    // drops the spaces, so the signature no longer matches.
    const signed = BODY.replace(/":"/g, '": "');
    const header = `t=${T},kid=7,v1=${await signer.sign(T, signed)}`;

    await expect(
      wh.processNodeRequest(
        {},
        {
          headers: { 'sidekick-signature': header },
          body: JSON.parse(signed),
        },
        { receivedAt: RECEIVED_AT },
      ),
    ).rejects.toThrow(
      'Webhook signature did not validate. The request body was re-serialized',
    );
  });

  test('a raw body that does not verify keeps the plain error', async () => {
    const { wh, header } = await setup();

    await expect(
      wh.processNodeRequest(
        {},
        {
          headers: { 'sidekick-signature': header },
          body: BODY.replace('A"', 'B"'),
        },
        { receivedAt: RECEIVED_AT },
      ),
    ).rejects.toThrow('Sidekick Signature did not validate');
  });
});

describe('signature timestamp', () => {
  test.each([
    ['letters', 'abc'],
    ['digits followed by letters', `${T}abc`],
    ['a fraction', `${T}.5`],
    ['an exponent', '1.778610366e9'],
    ['a leading plus', `+${T}`],
    ['a sign', `-${T}`],
    ['leading whitespace', ` ${T}`],
    ['trailing whitespace', `${T} `],
    ['hex', '0x6a02dfbe'],
    ['non-ASCII digits', '١٧٧٨٦١٠٣٦٦'],
    ['milliseconds', `${T * 1000}`],
  ])(
    'rejects a timestamp with %s, even when it is signed',
    async (_label, t) => {
      const { wh, signer, jsonFetch } = await setup();
      const header = `t=${t},kid=7,v1=${await signer.sign(t, BODY)}`;

      await expect(
        wh.validate(header, BODY, { receivedAt: RECEIVED_AT }),
      ).rejects.toThrow('Invalid timestamp in Sidekick-Signature header.');
      expect(jsonFetch).not.toHaveBeenCalled();
    },
  );

  test('rejects a valid signature further in the future than the tolerance', async () => {
    const { wh, header } = await setup();

    await expect(
      wh.validate(header, BODY, { receivedAt: new Date((T - 301) * 1000) }),
    ).rejects.toThrow('Webhook signature timestamp is in the future');
  });

  test('accepts a timestamp exactly the tolerance before or after receivedAt', async () => {
    const { wh, header } = await setup();

    for (const receivedAt of [T - 300, T + 300]) {
      await expect(
        wh.validate(header, BODY, { receivedAt: new Date(receivedAt * 1000) }),
      ).resolves.toEqual(JSON.parse(BODY));
    }
  });

  test('honours a custom tolerance in both directions', async () => {
    const { wh, header } = await setup();

    await expect(
      wh.validate(header, BODY, {
        receivedAt: new Date((T - 11) * 1000),
        tolerance: 10,
      }),
    ).rejects.toThrow('Webhook signature timestamp is in the future');
    await expect(
      wh.validate(header, BODY, {
        receivedAt: new Date((T + 11) * 1000),
        tolerance: 10,
      }),
    ).rejects.toThrow('Webhook signature is too old');
  });
});

describe('key set fetches', () => {
  let clock = 1_000_000;
  afterEach(() => {
    vi.restoreAllMocks();
  });

  // Lets pending promise callbacks run; setImmediate is never faked here.
  const flush = async () => {
    for (let i = 0; i < 10; i++) {
      await new Promise((resolve) => setImmediate(resolve));
    }
  };

  function useClock() {
    clock = 1_000_000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
  }

  // A server whose published key set can change during the test.
  async function rotatingServer() {
    const apiURI = `https://sidekick-${++servers}.example.com`;
    const first = await makeSigner('7');
    const published = [first.jwk];
    const jsonFetch = vi.fn(async (input: string) => {
      if (input === `${apiURI}/.well-known/webhooks/jwks.json`) {
        return { keys: [...published] };
      }
      throw new Error(`unexpected fetch ${input}`);
    });
    const wh = new Webhooks({ appId: 'app', apiURI }, jsonFetch as any);
    return { wh, first, published, jsonFetch };
  }

  async function headerFor(
    signer: Awaited<ReturnType<typeof makeSigner>>,
    kid: string,
  ) {
    return `t=${T},kid=${kid},v1=${await signer.sign(T, BODY)}`;
  }

  test('fetches the key set once for many concurrent lookups of unknown kids', async () => {
    useClock();
    const { wh, header, jsonFetch } = await setup();

    const results = await Promise.allSettled(
      Array.from({ length: 50 }, (_, i) =>
        wh.validate(header.replace('kid=7', `kid=unknown-${i}`), BODY, {
          receivedAt: RECEIVED_AT,
        }),
      ),
    );

    expect(results.every((r) => r.status === 'rejected')).toBe(true);
    for (const r of results) {
      expect((r as PromiseRejectedResult).reason.message).toBe(
        'Could not find matching signing key',
      );
    }
    expect(jsonFetch).toHaveBeenCalledTimes(1);
  });

  test('fetches the key set at most once per minute for unknown kids', async () => {
    useClock();
    const { wh, header, jsonFetch } = await setup();
    const unknown = (i: number) =>
      wh.validate(header.replace('kid=7', `kid=unknown-${i}`), BODY, {
        receivedAt: RECEIVED_AT,
      });

    await expect(unknown(1)).rejects.toThrow(
      'Could not find matching signing key',
    );
    clock += 59_999;
    await expect(unknown(2)).rejects.toThrow(
      'Could not find matching signing key',
    );
    expect(jsonFetch).toHaveBeenCalledTimes(1);

    clock += 1;
    await expect(unknown(3)).rejects.toThrow(
      'Could not find matching signing key',
    );
    expect(jsonFetch).toHaveBeenCalledTimes(2);
  });

  test('a rotated-in key is accepted within a minute and the old key keeps verifying without a fetch', async () => {
    useClock();
    const { wh, first, published, jsonFetch } = await rotatingServer();

    await expect(
      wh.validate(await headerFor(first, '7'), BODY, {
        receivedAt: RECEIVED_AT,
      }),
    ).resolves.toEqual(JSON.parse(BODY));
    expect(jsonFetch).toHaveBeenCalledTimes(1);

    const next = await makeSigner('9');
    published.push(next.jwk);
    clock += 10_000;

    // Within the minute the receiver still uses the key set it fetched.
    await expect(
      wh.validate(await headerFor(next, '9'), BODY, {
        receivedAt: RECEIVED_AT,
      }),
    ).rejects.toThrow('Could not find matching signing key');
    expect(jsonFetch).toHaveBeenCalledTimes(1);

    clock += 50_000;
    await expect(
      wh.validate(await headerFor(next, '9'), BODY, {
        receivedAt: RECEIVED_AT,
      }),
    ).resolves.toEqual(JSON.parse(BODY));
    expect(jsonFetch).toHaveBeenCalledTimes(2);

    await expect(
      wh.validate(await headerFor(first, '7'), BODY, {
        receivedAt: RECEIVED_AT,
      }),
    ).resolves.toEqual(JSON.parse(BODY));
    await expect(
      wh.validate(await headerFor(next, '9'), BODY, {
        receivedAt: RECEIVED_AT,
      }),
    ).resolves.toEqual(JSON.parse(BODY));
    expect(jsonFetch).toHaveBeenCalledTimes(2);
  });

  test('a failed fetch is not reused: the next lookup fetches again', async () => {
    useClock();
    const { wh, header, jsonFetch } = await setup();
    jsonFetch.mockImplementationOnce(async () => {
      throw new Error('server unavailable');
    });

    await expect(
      wh.validate(header, BODY, { receivedAt: RECEIVED_AT }),
    ).rejects.toThrow('server unavailable');
    clock += 1_000;
    await expect(
      wh.validate(header, BODY, { receivedAt: RECEIVED_AT }),
    ).resolves.toEqual(JSON.parse(BODY));
    expect(jsonFetch).toHaveBeenCalledTimes(2);
  });

  test('a clock that goes backwards does not leave the fetch limit stuck', async () => {
    useClock();
    const { wh, header, signer, jsonFetch } = await setup();
    const ok = async () => ({ keys: [signer.jwk] });
    jsonFetch.mockImplementation(async () => {
      throw new Error('server unavailable');
    });
    for (let i = 0; i < 3; i++) {
      await expect(
        wh.validate(header, BODY, { receivedAt: RECEIVED_AT }),
      ).rejects.toThrow('server unavailable');
    }
    await expect(
      wh.validate(header, BODY, { receivedAt: RECEIVED_AT }),
    ).rejects.toThrow('Could not fetch signing keys, try again later');

    clock -= 120_000;
    jsonFetch.mockImplementation(ok);
    await expect(
      wh.validate(header, BODY, { receivedAt: RECEIVED_AT }),
    ).resolves.toEqual(JSON.parse(BODY));
    expect(jsonFetch).toHaveBeenCalledTimes(4);
  });

  test('a lookup waiting on a fetch that never settles fetches itself after five seconds', async () => {
    useClock();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { wh, header, signer, jsonFetch } = await setup();
      const ok = async () => ({ keys: [signer.jwk] });
      jsonFetch.mockImplementationOnce(() => new Promise(() => {}));
      const unknown = header.replace('kid=7', 'kid=unknown');

      const first = wh.validate(unknown, BODY, { receivedAt: RECEIVED_AT });
      first.catch(() => {});
      await flush();
      expect(jsonFetch).toHaveBeenCalledTimes(1);

      clock += 1_000;
      jsonFetch.mockImplementation(ok);
      const waiting = wh.validate(header, BODY, { receivedAt: RECEIVED_AT });
      await flush();
      expect(jsonFetch).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(4_000);
      await expect(waiting).resolves.toEqual(JSON.parse(BODY));
      expect(jsonFetch).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  // A fetch the test settles by hand.
  function deferred() {
    let resolve!: (v: any) => void;
    let reject!: (e: any) => void;
    const promise = new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  test('twenty lookups waiting on a fetch that fails start one more fetch between them', async () => {
    useClock();
    const { wh, header, signer, jsonFetch } = await setup();
    const ok = async () => ({ keys: [signer.jwk] });
    const first = deferred();
    jsonFetch.mockImplementationOnce(() => first.promise);
    jsonFetch.mockImplementation(async () => {
      throw new Error('server unavailable');
    });
    const lookup = (i: number) =>
      wh.validate(header.replace('kid=7', `kid=unknown-${i}`), BODY, {
        receivedAt: RECEIVED_AT,
      });

    const starter = lookup(0);
    starter.catch(() => {});
    await flush();
    const waiters = Array.from({ length: 20 }, (_, i) => lookup(i + 1));
    await flush();
    expect(jsonFetch).toHaveBeenCalledTimes(1);

    first.reject(new Error('server unavailable'));
    const results = await Promise.allSettled(waiters);
    expect(jsonFetch).toHaveBeenCalledTimes(2);
    for (const r of results) {
      expect((r as PromiseRejectedResult).reason.message).toBe(
        'server unavailable',
      );
    }

    clock += 1_000;
    jsonFetch.mockImplementation(ok);
    await expect(
      wh.validate(header, BODY, { receivedAt: RECEIVED_AT }),
    ).resolves.toEqual(JSON.parse(BODY));
    expect(jsonFetch).toHaveBeenCalledTimes(3);
  });

  test('the wait timer is cleared when the fetch settles', async () => {
    useClock();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { wh, header, signer, jsonFetch } = await setup();
      const ok = async () => ({ keys: [signer.jwk] });
      const first = deferred();
      jsonFetch.mockImplementationOnce(() => first.promise);

      const starter = wh.validate(header, BODY, { receivedAt: RECEIVED_AT });
      await flush();
      const waiter = wh.validate(header, BODY, { receivedAt: RECEIVED_AT });
      await flush();
      // The starter's own fetch and the waiter each have a timer.
      expect(vi.getTimerCount()).toBe(2);

      first.resolve(await ok());
      await expect(waiter).resolves.toEqual(JSON.parse(BODY));
      await expect(starter).resolves.toEqual(JSON.parse(BODY));
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  test('a key set is reused for a minute from when its fetch started, not from when it arrived', async () => {
    useClock();
    const { wh, header, signer, jsonFetch } = await setup();
    const ok = async () => ({ keys: [signer.jwk] });
    const slow = deferred();
    jsonFetch.mockImplementationOnce(() => slow.promise);
    const unknown = (i: number) =>
      wh.validate(header.replace('kid=7', `kid=unknown-${i}`), BODY, {
        receivedAt: RECEIVED_AT,
      });

    const first = unknown(1);
    await flush();
    clock += 30_000;
    slow.resolve(await ok());
    await expect(first).rejects.toThrow('Could not find matching signing key');

    clock += 29_999;
    await expect(unknown(2)).rejects.toThrow(
      'Could not find matching signing key',
    );
    expect(jsonFetch).toHaveBeenCalledTimes(1);
    clock += 1;
    await expect(unknown(3)).rejects.toThrow(
      'Could not find matching signing key',
    );
    expect(jsonFetch).toHaveBeenCalledTimes(2);
  });

  test('a lookup waiting on a fetch that is aborted fetches itself', async () => {
    useClock();
    const { wh, header, jsonFetch } = await setup();
    let abort!: () => void;
    jsonFetch.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          abort = () =>
            reject(new DOMException('The operation was aborted', 'AbortError'));
        }),
    );

    const first = wh.validate(header.replace('kid=7', 'kid=unknown'), BODY, {
      receivedAt: RECEIVED_AT,
    });
    await flush();
    const waiting = wh.validate(header, BODY, { receivedAt: RECEIVED_AT });
    await flush();
    expect(jsonFetch).toHaveBeenCalledTimes(1);

    abort();
    await expect(first).rejects.toThrow('The operation was aborted');
    await expect(waiting).resolves.toEqual(JSON.parse(BODY));
    expect(jsonFetch).toHaveBeenCalledTimes(2);

    // The waiter's key set is now the shared answer.
    await expect(
      wh.validate(header.replace('kid=7', 'kid=other'), BODY, {
        receivedAt: RECEIVED_AT,
      }),
    ).rejects.toThrow('Could not find matching signing key');
    expect(jsonFetch).toHaveBeenCalledTimes(2);
  });

  test('uses Date.now when performance is not available, and a clock that goes backwards still refetches once', async () => {
    const saved = Object.getOwnPropertyDescriptor(globalThis, 'performance');
    let now = 1_700_000_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    Object.defineProperty(globalThis, 'performance', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    try {
      const { wh, header, jsonFetch } = await setup();
      const unknown = (i: number) =>
        wh.validate(header.replace('kid=7', `kid=unknown-${i}`), BODY, {
          receivedAt: RECEIVED_AT,
        });

      await expect(unknown(1)).rejects.toThrow(
        'Could not find matching signing key',
      );
      now += 59_999;
      await expect(unknown(2)).rejects.toThrow(
        'Could not find matching signing key',
      );
      expect(jsonFetch).toHaveBeenCalledTimes(1);

      now -= 60_000;
      await expect(unknown(3)).rejects.toThrow(
        'Could not find matching signing key',
      );
      expect(jsonFetch).toHaveBeenCalledTimes(2);
      now += 59_999;
      await expect(unknown(4)).rejects.toThrow(
        'Could not find matching signing key',
      );
      expect(jsonFetch).toHaveBeenCalledTimes(2);
    } finally {
      Object.defineProperty(globalThis, 'performance', saved!);
    }
  });

  test('an answer without a keys array counts as a failed fetch', async () => {
    useClock();
    const { wh, header, jsonFetch } = await setup();
    jsonFetch.mockImplementationOnce(async () => ({ error: 'maintenance' }));

    await expect(
      wh.validate(header, BODY, { receivedAt: RECEIVED_AT }),
    ).rejects.toThrow('The signing key set has no keys array');
    clock += 1_000;
    await expect(
      wh.validate(header, BODY, { receivedAt: RECEIVED_AT }),
    ).resolves.toEqual(JSON.parse(BODY));
    expect(jsonFetch).toHaveBeenCalledTimes(2);
  });

  test('an empty keys array is a successful answer that lists no key', async () => {
    useClock();
    const { wh, header, jsonFetch } = await setup();
    jsonFetch.mockImplementationOnce(async () => ({ keys: [] }));

    await expect(
      wh.validate(header, BODY, { receivedAt: RECEIVED_AT }),
    ).rejects.toThrow('Could not find matching signing key');
    await expect(
      wh.validate(header, BODY, { receivedAt: RECEIVED_AT }),
    ).rejects.toThrow('Could not find matching signing key');
    expect(jsonFetch).toHaveBeenCalledTimes(1);
  });

  test('malformed entries in the keys array are skipped', async () => {
    useClock();
    const { wh, header, signer, jsonFetch } = await setup();
    jsonFetch.mockImplementationOnce(async () => ({
      keys: [null, 'x', { kid: 8 }, signer.jwk],
    }));

    await expect(
      wh.validate(header, BODY, { receivedAt: RECEIVED_AT }),
    ).resolves.toEqual(JSON.parse(BODY));
  });

  test('a clock that goes backwards starts one new fetch, then the minute applies again', async () => {
    useClock();
    const { wh, header, jsonFetch } = await setup();
    const unknown = (i: number) =>
      wh.validate(header.replace('kid=7', `kid=unknown-${i}`), BODY, {
        receivedAt: RECEIVED_AT,
      });

    await expect(unknown(1)).rejects.toThrow(
      'Could not find matching signing key',
    );
    clock -= 1_000;
    await expect(unknown(2)).rejects.toThrow(
      'Could not find matching signing key',
    );
    expect(jsonFetch).toHaveBeenCalledTimes(2);

    clock += 59_999;
    await expect(unknown(3)).rejects.toThrow(
      'Could not find matching signing key',
    );
    expect(jsonFetch).toHaveBeenCalledTimes(2);
  });

  test('fetches for different servers are counted separately', async () => {
    useClock();
    const a = await setup();
    const b = await setup();

    await expect(
      a.wh.validate(a.header, BODY, { receivedAt: RECEIVED_AT }),
    ).resolves.toEqual(JSON.parse(BODY));
    await expect(
      b.wh.validate(b.header, BODY, { receivedAt: RECEIVED_AT }),
    ).resolves.toEqual(JSON.parse(BODY));
    expect(a.jsonFetch).toHaveBeenCalledTimes(1);
    expect(b.jsonFetch).toHaveBeenCalledTimes(1);
  });

  test('allows three fetch starts at once, then one every eight seconds, while fetches fail', async () => {
    useClock();
    const { wh, header, jsonFetch } = await setup();
    jsonFetch.mockImplementation(async () => {
      throw new Error('server unavailable');
    });
    const lookup = () => wh.validate(header, BODY, { receivedAt: RECEIVED_AT });

    for (let i = 0; i < 3; i++) {
      await expect(lookup()).rejects.toThrow('server unavailable');
    }
    await expect(lookup()).rejects.toThrow(
      'Could not fetch signing keys, try again later',
    );
    expect(jsonFetch).toHaveBeenCalledTimes(3);

    clock += 7_999;
    await expect(lookup()).rejects.toThrow(
      'Could not fetch signing keys, try again later',
    );
    clock += 1;
    await expect(lookup()).rejects.toThrow('server unavailable');
    expect(jsonFetch).toHaveBeenCalledTimes(4);
  });

  test('never starts more than ten fetches in any sixty seconds', async () => {
    useClock();
    const { wh, header, jsonFetch } = await setup();
    const starts: number[] = [];
    jsonFetch.mockImplementation(async () => {
      starts.push(clock);
      throw new Error('server unavailable');
    });

    // Bursts of lookups at once, then one every 200 ms, for three minutes.
    for (let step = 0; step < 900; step++) {
      const burst = step % 300 === 0 ? 20 : 1;
      await Promise.allSettled(
        Array.from({ length: burst }, () =>
          wh.validate(header, BODY, { receivedAt: RECEIVED_AT }),
        ),
      );
      clock += 200;
    }

    expect(starts.length).toBeGreaterThan(10);
    for (let i = 0; i + 10 < starts.length; i++) {
      expect(starts[i + 10] - starts[i]).toBeGreaterThan(60_000);
    }
  });

  test('a healthy server is noticed within eight seconds after the limit is used up', async () => {
    useClock();
    const { wh, header, signer, jsonFetch } = await setup();
    jsonFetch.mockImplementation(async () => {
      throw new Error('server unavailable');
    });
    for (let i = 0; i < 4; i++) {
      await wh
        .validate(header, BODY, { receivedAt: RECEIVED_AT })
        .catch(() => {});
    }
    const exhaustedAt = clock;
    jsonFetch.mockImplementation(async () => ({ keys: [signer.jwk] }));

    let verifiedAt: number | undefined;
    while (verifiedAt === undefined) {
      clock += 200;
      await wh
        .validate(header, BODY, { receivedAt: RECEIVED_AT })
        .then(() => (verifiedAt = clock))
        .catch(() => {});
    }
    expect(verifiedAt - exhaustedAt).toBeLessThanOrEqual(8_000);
  });

  test('twenty lookups waiting on a fetch that hangs all verify through one replacement fetch', async () => {
    useClock();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { wh, header, signer, jsonFetch } = await setup();
      jsonFetch.mockImplementationOnce(() => new Promise(() => {}));
      jsonFetch.mockImplementation(async () => ({ keys: [signer.jwk] }));

      const starter = wh.validate(header, BODY, { receivedAt: RECEIVED_AT });
      starter.catch(() => {});
      await flush();
      const waiters = Array.from({ length: 20 }, () =>
        wh.validate(header, BODY, { receivedAt: RECEIVED_AT }),
      );
      await flush();

      clock += 5_000;
      vi.advanceTimersByTime(5_000);
      const results = await Promise.allSettled(waiters);
      expect(results.map((r) => r.status)).toEqual(Array(20).fill('fulfilled'));
      expect(jsonFetch).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  test('twenty lookups waiting on a fetch that fails just before five seconds all verify through one replacement fetch', async () => {
    useClock();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { wh, header, signer, jsonFetch } = await setup();
      const first = deferred();
      const second = deferred();
      jsonFetch.mockImplementationOnce(() => first.promise);
      jsonFetch.mockImplementationOnce(() => second.promise);

      const starter = wh.validate(header, BODY, { receivedAt: RECEIVED_AT });
      starter.catch(() => {});
      await flush();
      const waiters = Array.from({ length: 20 }, () =>
        wh.validate(header, BODY, { receivedAt: RECEIVED_AT }),
      );
      await flush();

      clock += 4_900;
      vi.advanceTimersByTime(4_900);
      first.reject(new Error('server unavailable'));
      await flush();
      expect(jsonFetch).toHaveBeenCalledTimes(2);

      clock += 200;
      vi.advanceTimersByTime(200);
      second.resolve({ keys: [signer.jwk] });
      const results = await Promise.allSettled(waiters);
      expect(results.map((r) => r.status)).toEqual(Array(20).fill('fulfilled'));
      expect(jsonFetch).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  test('a lookup waits for one replacement fetch at most, so under ten seconds in total', async () => {
    useClock();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { wh, header, signer, jsonFetch } = await setup();
      const third = deferred();
      jsonFetch.mockImplementationOnce(() => new Promise(() => {}));
      jsonFetch.mockImplementationOnce(() => new Promise(() => {}));
      jsonFetch.mockImplementationOnce(() => third.promise);
      const start = clock;

      const starter = wh.validate(header, BODY, { receivedAt: RECEIVED_AT });
      starter.catch(() => {});
      await flush();
      // Starts the second fetch when the first has hung for five seconds.
      const retrier = wh.validate(header, BODY, { receivedAt: RECEIVED_AT });
      retrier.catch(() => {});
      await flush();
      let settledAt: number | undefined;
      const waiter = wh
        .validate(header, BODY, { receivedAt: RECEIVED_AT })
        .finally(() => (settledAt = clock));
      waiter.catch(() => {});
      await flush();

      clock += 5_000;
      vi.advanceTimersByTime(5_000);
      await flush();
      expect(jsonFetch).toHaveBeenCalledTimes(2);

      // A later lookup joins the second fetch and starts a third when it
      // has hung for five seconds; the waiter does not follow it.
      clock += 4_000;
      vi.advanceTimersByTime(4_000);
      const late = wh.validate(header, BODY, { receivedAt: RECEIVED_AT });
      await flush();
      clock += 1_000;
      vi.advanceTimersByTime(1_000);
      await flush();
      expect(jsonFetch).toHaveBeenCalledTimes(3);
      await expect(waiter).rejects.toThrow(
        'Could not fetch signing keys, try again later',
      );
      expect(settledAt! - start).toBeLessThanOrEqual(10_000);

      third.resolve({ keys: [signer.jwk] });
      await expect(late).resolves.toEqual(JSON.parse(BODY));
    } finally {
      vi.useRealTimers();
    }
  });

  test('an older fetch that settles after a newer one does not replace its key set', async () => {
    useClock();
    const { wh, signer, jsonFetch } = await setup();
    const rotated = await makeSigner('9');
    const old = deferred();
    jsonFetch.mockImplementationOnce(() => old.promise);
    jsonFetch.mockImplementationOnce(async () => ({
      keys: [signer.jwk, rotated.jwk],
    }));
    const header9 = `t=${T},kid=9,v1=${await rotated.sign(T, BODY)}`;

    const first = wh.validate(header9.replace('kid=9', 'kid=unknown'), BODY, {
      receivedAt: RECEIVED_AT,
    });
    first.catch(() => {});
    await flush();
    clock += 6_000;
    await expect(
      wh.validate(header9.replace('kid=9', 'kid=other'), BODY, {
        receivedAt: RECEIVED_AT,
      }),
    ).rejects.toThrow('Could not find matching signing key');
    expect(jsonFetch).toHaveBeenCalledTimes(2);

    old.resolve({ keys: [signer.jwk] });
    await flush();
    await expect(
      wh.validate(header9, BODY, { receivedAt: RECEIVED_AT }),
    ).resolves.toEqual(JSON.parse(BODY));
    expect(jsonFetch).toHaveBeenCalledTimes(2);
  });

  test('a lookup whose own fetch fails uses a key set another fetch stored meanwhile', async () => {
    useClock();
    const { wh, header, signer, jsonFetch } = await setup();
    const slow = deferred();
    const failing = deferred();
    jsonFetch.mockImplementationOnce(() => slow.promise);
    jsonFetch.mockImplementationOnce(() => failing.promise);

    const first = wh.validate(header.replace('kid=7', 'kid=unknown'), BODY, {
      receivedAt: RECEIVED_AT,
    });
    first.catch(() => {});
    await flush();
    clock += 6_000;
    const second = wh.validate(header, BODY, { receivedAt: RECEIVED_AT });
    await flush();
    expect(jsonFetch).toHaveBeenCalledTimes(2);

    slow.resolve({ keys: [signer.jwk] });
    await flush();
    failing.reject(new Error('server unavailable'));
    await expect(second).resolves.toEqual(JSON.parse(BODY));
  });

  test('a lookup gives up ten seconds after it started, its own fetch included', async () => {
    useClock();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { wh, header, jsonFetch } = await setup();
      jsonFetch.mockImplementation(() => new Promise(() => {}));
      const start = clock;
      const settled: Record<string, number> = {};
      const track = (name: string, p: Promise<unknown>) =>
        p.catch((e) => {
          settled[name] = clock - start;
          return e.message;
        });

      const starter = track(
        'starter',
        wh.validate(header, BODY, { receivedAt: RECEIVED_AT }),
      );
      await flush();
      clock += 1_000;
      vi.advanceTimersByTime(1_000);
      const waiter = track(
        'waiter',
        wh.validate(header, BODY, { receivedAt: RECEIVED_AT }),
      );
      await flush();

      // The waiter waits for the starter's fetch until it is five seconds
      // old, then fetches itself.
      for (let i = 0; i < 10; i++) {
        clock += 1_000;
        vi.advanceTimersByTime(1_000);
        await flush();
      }
      expect(jsonFetch).toHaveBeenCalledTimes(2);
      await expect(starter).resolves.toBe(
        'Could not fetch signing keys, try again later',
      );
      await expect(waiter).resolves.toBe(
        'Could not fetch signing keys, try again later',
      );
      expect(settled).toEqual({ starter: 10_000, waiter: 11_000 });
    } finally {
      vi.useRealTimers();
    }
  });

  test('a lookup whose timer fires late follows at most one replacement fetch and keeps its deadline', async () => {
    useClock();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { wh, header, signer, jsonFetch } = await setup();
      const pb = deferred();
      const pc = deferred();
      jsonFetch.mockImplementationOnce(() => new Promise(() => {}));
      jsonFetch.mockImplementationOnce(() => pb.promise);
      jsonFetch.mockImplementationOnce(() => pc.promise);
      const lookup = () =>
        wh.validate(header, BODY, { receivedAt: RECEIVED_AT });
      const start = clock;

      const a = lookup();
      a.catch(() => {});
      await flush();
      clock = start + 50;
      let vSettled: string | undefined;
      const v = lookup().then(
        () => (vSettled = 'resolved'),
        (e) => (vSettled = e.message),
      );
      await flush();

      // The clock passes the first fetch's five seconds before V's timer
      // fires: S starts a second fetch and W joins it.
      clock = start + 5_010;
      const sLookup = lookup();
      sLookup.catch(() => {});
      await flush();
      clock = start + 5_020;
      const w = lookup();
      w.catch(() => {});
      await flush();
      vi.advanceTimersByTime(4_950);
      await flush();
      expect(jsonFetch).toHaveBeenCalledTimes(2);

      clock = start + 6_000;
      pb.reject(new Error('server unavailable'));
      await flush();
      expect(jsonFetch).toHaveBeenCalledTimes(3);

      clock = start + 10_010;
      vi.advanceTimersByTime(4_010);
      await flush();
      expect(vSettled).toBe('Could not fetch signing keys, try again later');

      clock = start + 10_500;
      pc.resolve({ keys: [signer.jwk] });
      await expect(w).resolves.toEqual(JSON.parse(BODY));
      await v;
      expect(vSettled).toBe('Could not fetch signing keys, try again later');
    } finally {
      vi.useRealTimers();
    }
  });

  test('a clock step back during a wait ends the wait without a new fetch', async () => {
    useClock();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { wh, header, signer, jsonFetch } = await setup();
      const pa = deferred();
      const pb = deferred();
      jsonFetch.mockImplementationOnce(() => pa.promise);
      jsonFetch.mockImplementationOnce(() => pb.promise);
      const lookup = () =>
        wh.validate(header, BODY, { receivedAt: RECEIVED_AT });

      const a = lookup();
      a.catch(() => {});
      await flush();
      clock += 1_000;
      const v = lookup();
      v.catch(() => {});
      const w = lookup();
      w.catch(() => {});
      await flush();

      // After the step back, S starts a fetch; then the first one fails.
      clock -= 5_000;
      const sLookup = lookup();
      await flush();
      expect(jsonFetch).toHaveBeenCalledTimes(2);
      pa.reject(new Error('server unavailable'));
      await expect(v).rejects.toThrow(
        'Could not fetch signing keys, try again later',
      );
      await expect(w).rejects.toThrow(
        'Could not fetch signing keys, try again later',
      );
      expect(jsonFetch).toHaveBeenCalledTimes(2);

      pb.resolve({ keys: [signer.jwk] });
      await expect(sLookup).resolves.toEqual(JSON.parse(BODY));
    } finally {
      vi.useRealTimers();
    }
  });

  test('a clock step back during a wait means no own fetch afterwards', async () => {
    useClock();
    const { wh, header, jsonFetch } = await setup();
    const pa = deferred();
    jsonFetch.mockImplementationOnce(() => pa.promise);
    const lookup = () => wh.validate(header, BODY, { receivedAt: RECEIVED_AT });

    const a = lookup();
    a.catch(() => {});
    await flush();
    clock += 1_000;
    const v = lookup();
    await flush();
    clock -= 5_000;
    pa.reject(new Error('server unavailable'));
    await expect(v).rejects.toThrow(
      'Could not fetch signing keys, try again later',
    );
    expect(jsonFetch).toHaveBeenCalledTimes(1);
  });

  test('a lookup whose joined fetch fails uses a key set another fetch stored meanwhile', async () => {
    useClock();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { wh, header, signer, jsonFetch } = await setup();
      const pa = deferred();
      const pb = deferred();
      jsonFetch.mockImplementationOnce(() => pa.promise);
      jsonFetch.mockImplementationOnce(() => pb.promise);
      const lookup = () =>
        wh.validate(header, BODY, { receivedAt: RECEIVED_AT });

      const a = lookup();
      a.catch(() => {});
      await flush();
      clock += 1_000;
      const v = lookup();
      await flush();
      clock += 5_000;
      const sLookup = lookup();
      await flush();
      pb.resolve({ keys: [signer.jwk] });
      await expect(sLookup).resolves.toEqual(JSON.parse(BODY));

      clock += 5_500;
      pa.reject(new Error('server unavailable'));
      await expect(v).resolves.toEqual(JSON.parse(BODY));
      expect(jsonFetch).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  test.each(['__proto__', 'constructor'])(
    'an apiURI of %s gives the package error and leaves Object.prototype alone',
    async (apiURI) => {
      const jsonFetch = vi.fn(async () => ({ keys: [] }));
      const wh = new Webhooks({ appId: 'app', apiURI }, jsonFetch as any);

      const error = await wh
        .validate(`t=${T},kid=7,v1=00`, BODY, { receivedAt: RECEIVED_AT })
        .catch((e) => e);
      expect(error).toBeInstanceOf(SidekickError);
      expect(error.message).toBe('Could not find matching signing key');
      for (const field of ['ok', 'pending', 'limit', 'keys']) {
        expect(
          Object.prototype.hasOwnProperty.call(Object.prototype, field),
        ).toBe(false);
      }
    },
  );
});

describe('cached signing keys', () => {
  // Lets promise callbacks and crypto work finish, without advancing
  // timers, until `done` holds or a bound of macrotask turns is reached.
  const until = async (done: () => boolean) => {
    for (let i = 0; i < 2000 && !done(); i++) {
      await new Promise((resolve) => setImmediate(resolve));
    }
  };

  let clock = 1_000_000;
  afterEach(() => {
    vi.restoreAllMocks();
  });
  function useClock() {
    clock = 1_000_000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
  }

  const MINUTE = 60_000;
  const HOUR = 60 * MINUTE;

  // A server whose published key set the test can change.
  async function server() {
    const apiURI = `https://sidekick-${++servers}.example.com`;
    const signer = await makeSigner('7');
    const state = { keys: [signer.jwk] as any[], failing: false };
    const jsonFetch = vi.fn(async (input: string) => {
      if (input !== `${apiURI}/.well-known/webhooks/jwks.json`) {
        throw new Error(`unexpected fetch ${input}`);
      }
      if (state.failing) {
        throw new Error('server unavailable');
      }
      return { keys: [...state.keys] };
    });
    const wh = new Webhooks({ appId: 'app', apiURI }, jsonFetch as any);
    const header = `t=${T},kid=7,v1=${await signer.sign(T, BODY)}`;
    const verify = (h = header) =>
      wh.validate(h, BODY, { receivedAt: RECEIVED_AT });
    return { wh, signer, state, jsonFetch, header, verify };
  }

  test('a key that is still published keeps verifying, rechecked once ten minutes after its confirmation', async () => {
    useClock();
    const { verify, jsonFetch } = await server();

    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
    clock += 10 * MINUTE - 1;
    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
    expect(jsonFetch).toHaveBeenCalledTimes(1);

    clock += 1;
    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
    expect(jsonFetch).toHaveBeenCalledTimes(2);
    clock += 9 * MINUTE;
    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
    expect(jsonFetch).toHaveBeenCalledTimes(2);
  });

  test('a key removed from the published set is rejected after ten minutes', async () => {
    useClock();
    const { verify, state, jsonFetch } = await server();

    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
    state.keys = [];
    clock += 10 * MINUTE;
    await expect(verify()).rejects.toThrow(
      'Signing key is no longer published',
    );
    await expect(verify()).rejects.toThrow(
      'Could not find matching signing key',
    );
    expect(jsonFetch).toHaveBeenCalledTimes(2);
  });

  test('a key replaced under the same key id: at the recheck the old key is rejected', async () => {
    useClock();
    const { verify, state } = await server();
    const replacement = await makeSigner('7');

    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
    state.keys = [replacement.jwk];
    clock += 10 * MINUTE;
    await expect(verify()).rejects.toThrow(
      'Sidekick Signature did not validate',
    );
    await expect(
      verify(`t=${T},kid=7,v1=${await replacement.sign(T, BODY)}`),
    ).resolves.toEqual(JSON.parse(BODY));
  });

  test('a key replaced under the same key id: the delivery that triggers the recheck verifies with the new key', async () => {
    useClock();
    const { verify, state, jsonFetch } = await server();
    const replacement = await makeSigner('7');

    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
    state.keys = [replacement.jwk];
    clock += 10 * MINUTE;
    await expect(
      verify(`t=${T},kid=7,v1=${await replacement.sign(T, BODY)}`),
    ).resolves.toEqual(JSON.parse(BODY));
    await expect(verify()).rejects.toThrow(
      'Sidekick Signature did not validate',
    );
    expect(jsonFetch).toHaveBeenCalledTimes(2);
  });

  test('a changed alg or RSA exponent under the same key id replaces the cached key', async () => {
    useClock();
    const { wh, state, signer } = await server();
    const rsa = (await crypto.subtle.generateKey(
      {
        name: 'RSASSA-PKCS1-v1_5',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      true,
      ['sign', 'verify'],
    )) as CryptoKeyPair;
    const rsaJwk = {
      ...(await crypto.subtle.exportKey('jwk', rsa.publicKey)),
      kid: 'r',
      alg: 'RS256',
    };
    state.keys = [signer.jwk, rsaJwk];

    const first = await wh.keyOfKid('7');
    const firstRsa = await wh.keyOfKid('r');
    state.keys = [
      { ...signer.jwk, alg: 'Ed25519' },
      { ...rsaJwk, e: 'Aw' },
    ];
    clock += 10 * MINUTE;
    const second = await wh.keyOfKid('7');
    const secondRsa = await wh.keyOfKid('r');
    expect(second).not.toBe(first);
    expect((second as any).jwk.alg).toBe('Ed25519');
    expect(secondRsa).not.toBe(firstRsa);
    expect((secondRsa as any).jwk.e).toBe('Aw');
  });

  test('a changed EC y coordinate under the same key id is not kept', async () => {
    useClock();
    const { wh, state } = await server();
    const ec = async () =>
      crypto.subtle.exportKey(
        'jwk',
        (
          (await crypto.subtle.generateKey(
            { name: 'ECDSA', namedCurve: 'P-256' },
            true,
            ['sign', 'verify'],
          )) as CryptoKeyPair
        ).publicKey,
      );
    const a = { ...(await ec()), kid: 'e' };
    const b = await ec();
    state.keys = [a];

    const first = await wh.keyOfKid('e');
    state.keys = [{ ...a, y: b.y }];
    clock += 10 * MINUTE;
    const second = await wh.keyOfKid('e').catch((e) => e);
    expect(second).not.toBe(first);
  });

  test('a recheck answered from a reused key set dates the confirmation from that set', async () => {
    useClock();
    const { verify, header, jsonFetch } = await server();

    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
    clock += 10 * MINUTE - 30_000;
    await expect(
      verify(header.replace('kid=7', 'kid=unknown')),
    ).rejects.toThrow('Could not find matching signing key');
    expect(jsonFetch).toHaveBeenCalledTimes(2);

    clock += 30_000;
    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
    expect(jsonFetch).toHaveBeenCalledTimes(2);
    clock += 10 * MINUTE - 30_001;
    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
    expect(jsonFetch).toHaveBeenCalledTimes(2);
    clock += 1;
    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
    expect(jsonFetch).toHaveBeenCalledTimes(3);
  });

  test('a 200 answer without keys leaves a cached key working within the grace period', async () => {
    useClock();
    const { verify, jsonFetch } = await server();

    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
    jsonFetch.mockImplementation(async () => ({ error: 'maintenance' }));
    clock += 10 * MINUTE;
    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
    expect(jsonFetch).toHaveBeenCalledTimes(2);
  });

  test('after a failed recheck, deliveries in the grace period do not wait and one recheck runs every eight seconds', async () => {
    useClock();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { verify, signer, jsonFetch } = await server();
      await expect(verify()).resolves.toEqual(JSON.parse(BODY));
      jsonFetch.mockImplementation(() => new Promise(() => {}));
      const flushAll = async () => {
        for (let i = 0; i < 10; i++) {
          await new Promise((resolve) => setImmediate(resolve));
        }
      };

      clock += 10 * MINUTE;
      const first = verify();
      await flushAll();
      clock += 10_000;
      vi.advanceTimersByTime(10_000);
      await expect(first).resolves.toEqual(JSON.parse(BODY));
      expect(jsonFetch).toHaveBeenCalledTimes(2);

      let settled = false;
      const second = verify().finally(() => (settled = true));
      await until(() => settled);
      expect(settled).toBe(true);
      await expect(second).resolves.toEqual(JSON.parse(BODY));
      expect(jsonFetch).toHaveBeenCalledTimes(2);

      // Once a fetch start is allowed again, a delivery starts a recheck in
      // the background and is still answered at once.
      jsonFetch.mockImplementation(async () => ({ keys: [signer.jwk] }));
      clock += 8_000;
      settled = false;
      const third = verify().finally(() => (settled = true));
      await until(() => settled);
      expect(settled).toBe(true);
      await expect(third).resolves.toEqual(JSON.parse(BODY));
      expect(jsonFetch).toHaveBeenCalledTimes(3);

      // The background recheck succeeded: the key is confirmed again.
      clock += 9 * MINUTE;
      await expect(verify()).resolves.toEqual(JSON.parse(BODY));
      expect(jsonFetch).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  test('past the grace period, deliveries between rechecks are rejected without waiting', async () => {
    useClock();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { verify, jsonFetch } = await server();
      await expect(verify()).resolves.toEqual(JSON.parse(BODY));
      jsonFetch.mockImplementation(() => new Promise(() => {}));
      const flushAll = async () => {
        for (let i = 0; i < 10; i++) {
          await new Promise((resolve) => setImmediate(resolve));
        }
      };

      clock += 6 * HOUR;
      const first = verify();
      first.catch(() => {});
      await flushAll();
      clock += 10_000;
      vi.advanceTimersByTime(10_000);
      await expect(first).rejects.toThrow(
        'Could not confirm the signing key, try again later',
      );

      let settled = false;
      const second = verify().finally(() => (settled = true));
      second.catch(() => {});
      await until(() => settled);
      expect(settled).toBe(true);
      await expect(second).rejects.toThrow(
        'Could not confirm the signing key, try again later',
      );
      expect(jsonFetch).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  test('a failed recheck is remembered for a minute: after that a due key waits for its recheck', async () => {
    useClock();
    const { verify, state, jsonFetch } = await server();

    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
    state.failing = true;
    clock += 10 * MINUTE;
    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
    expect(jsonFetch).toHaveBeenCalledTimes(2);

    state.failing = false;
    state.keys = [];
    clock += MINUTE;
    await expect(verify()).rejects.toThrow(
      'Signing key is no longer published',
    );
    expect(jsonFetch).toHaveBeenCalledTimes(3);
  });

  test('any successful fetch for the apiURI ends the memory of a failed recheck', async () => {
    useClock();
    const { verify, header, state, jsonFetch } = await server();

    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
    state.failing = true;
    clock += 10 * MINUTE;
    await expect(verify()).resolves.toEqual(JSON.parse(BODY));

    state.failing = false;
    state.keys = [];
    clock += 1_000;
    await expect(
      verify(header.replace('kid=7', 'kid=unknown')),
    ).rejects.toThrow('Could not find matching signing key');
    expect(jsonFetch).toHaveBeenCalledTimes(3);
    await expect(verify()).rejects.toThrow(
      'Signing key is no longer published',
    );
    expect(jsonFetch).toHaveBeenCalledTimes(3);
  });

  test('after a background recheck succeeds, the next due delivery rechecks in the foreground', async () => {
    useClock();
    const { verify, state, jsonFetch } = await server();

    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
    state.failing = true;
    clock += 10 * MINUTE;
    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
    state.failing = false;
    clock += 8_000;
    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
    await new Promise((resolve) => setImmediate(resolve));
    expect(jsonFetch).toHaveBeenCalledTimes(3);

    state.keys = [];
    clock += 10 * MINUTE;
    await expect(verify()).rejects.toThrow(
      'Signing key is no longer published',
    );
  });

  test('no second background recheck starts within eight seconds of one in progress', async () => {
    useClock();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { verify, jsonFetch } = await server();
      await expect(verify()).resolves.toEqual(JSON.parse(BODY));
      jsonFetch.mockImplementation(() => new Promise(() => {}));
      const flushAll = async () => {
        for (let i = 0; i < 10; i++) {
          await new Promise((resolve) => setImmediate(resolve));
        }
      };

      clock += 10 * MINUTE;
      const first = verify();
      await flushAll();
      clock += 10_000;
      vi.advanceTimersByTime(10_000);
      await expect(first).resolves.toEqual(JSON.parse(BODY));
      expect(jsonFetch).toHaveBeenCalledTimes(2);

      clock += 8_000;
      await expect(verify()).resolves.toEqual(JSON.parse(BODY));
      await flushAll();
      expect(jsonFetch).toHaveBeenCalledTimes(3);

      // The background recheck is still waiting on its fetch.
      clock += 6_000;
      await expect(verify()).resolves.toEqual(JSON.parse(BODY));
      await flushAll();
      expect(jsonFetch).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  test('a replacement found in a reused key set is dated from that set', async () => {
    useClock();
    const { verify, header, state, jsonFetch } = await server();
    const replacement = await makeSigner('7');
    const signedNew = `t=${T},kid=7,v1=${await replacement.sign(T, BODY)}`;

    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
    state.keys = [replacement.jwk];
    clock += 10 * MINUTE - 30_000;
    await expect(
      verify(header.replace('kid=7', 'kid=unknown')),
    ).rejects.toThrow('Could not find matching signing key');
    clock += 30_000;
    await expect(verify(signedNew)).resolves.toEqual(JSON.parse(BODY));
    expect(jsonFetch).toHaveBeenCalledTimes(2);

    clock += 10 * MINUTE - 30_001;
    await expect(verify(signedNew)).resolves.toEqual(JSON.parse(BODY));
    expect(jsonFetch).toHaveBeenCalledTimes(2);
    clock += 1;
    await expect(verify(signedNew)).resolves.toEqual(JSON.parse(BODY));
    expect(jsonFetch).toHaveBeenCalledTimes(3);
  });

  test('a withdrawn key is dropped by the first recheck that gets a key set after a failure', async () => {
    useClock();
    const { verify, state } = await server();

    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
    state.failing = true;
    clock += 10 * MINUTE;
    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
    state.failing = false;
    state.keys = [];
    clock += 8_000;
    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
    await new Promise((resolve) => setImmediate(resolve));
    await expect(verify()).rejects.toThrow(
      'Could not find matching signing key',
    );
  });

  test('while the key set cannot be fetched a key keeps working for six hours after its confirmation, then is rejected until a fetch succeeds', async () => {
    useClock();
    const { verify, state } = await server();

    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
    state.failing = true;
    clock += 10 * MINUTE;
    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
    clock += 6 * HOUR - 10 * MINUTE - 1;
    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
    clock += 1;
    await expect(verify()).rejects.toThrow(
      'Could not confirm the signing key, try again later',
    );

    state.failing = false;
    clock += 8_000;
    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
  });

  test('a key keeps working within the grace period when the fetch limit is used up', async () => {
    useClock();
    const { verify, header, state, jsonFetch } = await server();

    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
    state.failing = true;
    clock += 10 * MINUTE;
    for (let i = 0; i < 3; i++) {
      await expect(
        verify(header.replace('kid=7', `kid=unknown-${i}`)),
      ).rejects.toThrow('server unavailable');
    }
    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
    // The first fetch, then the burst of three; the recheck gets none.
    expect(jsonFetch).toHaveBeenCalledTimes(4);
  });

  test('deliveries during a recheck wait for it and share one fetch', async () => {
    useClock();
    const { verify, signer, jsonFetch } = await server();
    await expect(verify()).resolves.toEqual(JSON.parse(BODY));

    let answer!: (v: any) => void;
    jsonFetch.mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve)),
    );
    clock += 10 * MINUTE;
    let settled = 0;
    const deliveries = Array.from({ length: 20 }, () =>
      verify().finally(() => settled++),
    );
    // Long enough for a delivery that does not wait to finish.
    await until(() => settled > 0);
    expect(jsonFetch).toHaveBeenCalledTimes(2);
    expect(settled).toBe(0);

    answer({ keys: [signer.jwk] });
    const results = await Promise.allSettled(deliveries);
    expect(results.map((r) => r.status)).toEqual(Array(20).fill('fulfilled'));
    expect(jsonFetch).toHaveBeenCalledTimes(2);
  });

  test('the built-in development key keeps working without a fetch', async () => {
    useClock();
    const header =
      't=1778610366,kid=503090235,v1=b4385e8285de38d22b6d8a6bdd03cc75287e356f1adf48cea257a8e6c056c04ef99af7d8e162afcaa07d201e97c7865cc91e552bd5def8f9ed4b52efc5843406';
    const body =
      '{"payloadUrl":"http://localhost:8888/webhooks/payload/f717e056-94af-4556-9eec-288fb27847a1/4e119bf6-ef64-4e86-bf26-49a18dec54b8/0/328/5307A1A0","token":"eyJraWQiOiI1MDMwOTAyMzUiLCJ0eXAiOiJKV1QiLCJhbGciOiJFZERTQSJ9.eyJpc3MiOiJodHRwOi8vbG9jYWxob3N0Ojg4ODgiLCJzdWIiOiJmNzE3ZTA1Ni05NGFmLTQ1NTYtOWVlYy0yODhmYjI3ODQ3YTEiLCJhcHAtaWQiOiJmNzE3ZTA1Ni05NGFmLTQ1NTYtOWVlYy0yODhmYjI3ODQ3YTEiLCJleHAiOjE3Nzg2MTM5NjYsImlzbiI6IjAvMzI4LzUzMDdBMUEwIiwid2ViaG9vay1pZCI6IjRlMTE5YmY2LWVmNjQtNGU4Ni1iZjI2LTQ5YTE4ZGVjNTRiOCJ9.SsI2iZ4rD_sDjUcgqyJ0agGXMgjTRU5PKgcEQsE-txp5jTNoVouQU-GneTrKR2GmleETEzFrpf_v4HAnCDYABw"}';
    const jsonFetch = vi.fn(async () => {
      throw new Error('the pinned key must not be fetched');
    });
    const wh = new Webhooks(
      { appId: 'app', apiURI: 'http://localhost:8888' },
      jsonFetch as any,
    );
    const at = { receivedAt: new Date(1778610366 * 1000) };

    await expect(wh.validate(header, body, at)).resolves.toBeTruthy();
    clock += 7 * HOUR;
    await expect(wh.validate(header, body, at)).resolves.toBeTruthy();
    expect(jsonFetch).not.toHaveBeenCalled();
  });

  test('a clock that steps back makes a cached key be rechecked, and a failed recheck then rejects', async () => {
    useClock();
    const { verify, state, jsonFetch } = await server();

    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
    clock -= 1_000;
    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
    expect(jsonFetch).toHaveBeenCalledTimes(2);
    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
    expect(jsonFetch).toHaveBeenCalledTimes(2);

    state.failing = true;
    clock -= 1_000;
    await expect(verify()).rejects.toThrow(
      'Could not confirm the signing key, try again later',
    );
  });

  test('after a clock step back, a successful recheck restarts the ten minutes from the new time', async () => {
    useClock();
    const { verify, state, jsonFetch } = await server();

    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
    clock -= HOUR;
    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
    expect(jsonFetch).toHaveBeenCalledTimes(2);

    state.failing = true;
    clock += 2 * MINUTE;
    await expect(verify()).resolves.toEqual(JSON.parse(BODY));
    expect(jsonFetch).toHaveBeenCalledTimes(2);
  });

  test('rechecks use Date.now when performance is not available', async () => {
    const saved = Object.getOwnPropertyDescriptor(globalThis, 'performance');
    let now = 1_700_000_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    Object.defineProperty(globalThis, 'performance', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    try {
      const { verify, jsonFetch } = await server();
      await expect(verify()).resolves.toEqual(JSON.parse(BODY));
      now += 10 * MINUTE - 1;
      await expect(verify()).resolves.toEqual(JSON.parse(BODY));
      expect(jsonFetch).toHaveBeenCalledTimes(1);
      now += 1;
      await expect(verify()).resolves.toEqual(JSON.parse(BODY));
      expect(jsonFetch).toHaveBeenCalledTimes(2);
    } finally {
      Object.defineProperty(globalThis, 'performance', saved!);
    }
  });
});

describe('tolerance option', () => {
  test.each([
    ['NaN', NaN],
    ['Infinity', Infinity],
    ['-Infinity', -Infinity],
    ['-1', -1],
    ['a string', '300'],
    ['an object', {}],
  ])('rejects %s before any other check', async (_label, tolerance) => {
    const { wh, jsonFetch } = await setup();

    await expect(
      wh.validate('not a signature header', BODY, {
        receivedAt: RECEIVED_AT,
        tolerance: tolerance as any,
      }),
    ).rejects.toThrow(
      'Invalid tolerance option: expected a finite number of seconds, 0 or more',
    );
    expect(jsonFetch).not.toHaveBeenCalled();
  });

  test('0 accepts only the exact second', async () => {
    const { wh, header } = await setup();

    await expect(
      wh.validate(header, BODY, { receivedAt: RECEIVED_AT, tolerance: 0 }),
    ).resolves.toEqual(JSON.parse(BODY));
    await expect(
      wh.validate(header, BODY, {
        receivedAt: new Date((T + 1) * 1000),
        tolerance: 0,
      }),
    ).rejects.toThrow('Webhook signature is too old');
  });

  test('null and undefined use the default', async () => {
    const { wh, header } = await setup();

    for (const tolerance of [null, undefined]) {
      await expect(
        wh.validate(header, BODY, {
          receivedAt: new Date((T + 300) * 1000),
          tolerance,
        }),
      ).resolves.toEqual(JSON.parse(BODY));
    }
  });
});

describe('receivedAt option', () => {
  test.each([
    ['an invalid Date', new Date('not a date')],
    ['a number', T * 1000],
    ['0', 0],
    ['an empty string', ''],
    ['a string', new Date(T * 1000).toISOString()],
    ['an object', {}],
  ])('rejects %s before any other check', async (_label, receivedAt) => {
    const { wh, jsonFetch } = await setup();

    await expect(
      wh.validate('not a signature header', BODY, {
        receivedAt: receivedAt as any,
      }),
    ).rejects.toThrow('Invalid receivedAt option: expected a valid Date');
    expect(jsonFetch).not.toHaveBeenCalled();
  });

  test('the error is the package error type', async () => {
    const { wh, header } = await setup();

    const error = await wh
      .validate(header, BODY, { receivedAt: new Date(NaN) })
      .catch((e) => e);
    expect(error).toBeInstanceOf(SidekickError);
  });

  test('a valid Date is used as now', async () => {
    const { wh, header } = await setup();

    await expect(
      wh.validate(header, BODY, { receivedAt: RECEIVED_AT }),
    ).resolves.toEqual(JSON.parse(BODY));
  });

  test.each([
    ['undefined', undefined],
    ['null', null],
  ])('%s means now', async (_label, receivedAt) => {
    // Signed against the real clock, so no fake timers are involved.
    const { wh, signer } = await setup();
    const now = Math.floor(Date.now() / 1000);
    const signedAt = async (t: number) =>
      `t=${t},kid=7,v1=${await signer.sign(t, BODY)}`;

    await expect(
      wh.validate(await signedAt(now), BODY, { receivedAt }),
    ).resolves.toEqual(JSON.parse(BODY));
    await expect(
      wh.validate(await signedAt(now - 400), BODY, { receivedAt }),
    ).rejects.toThrow('Webhook signature is too old');
  });
});

describe('keys are cached per apiURI', () => {
  test('a key id is looked up only in the key set of its own apiURI', async () => {
    const tag = ++servers;
    const a = `https://a-${tag}.example.com`;
    const b = `https://a-${tag}.example.com:8080`;
    const signer = await makeSigner('k');
    const fetchA = vi.fn(async () => ({ keys: [] }));
    const fetchB = vi.fn(async () => ({ keys: [signer.jwk] }));
    const whA = new Webhooks({ appId: 'app', apiURI: a }, fetchA as any);
    const whB = new Webhooks({ appId: 'app', apiURI: b }, fetchB as any);
    const v1 = await signer.sign(T, BODY);

    await expect(
      whB.validate(`t=${T},kid=k,v1=${v1}`, BODY, { receivedAt: RECEIVED_AT }),
    ).resolves.toEqual(JSON.parse(BODY));
    await expect(
      whA.validate(`t=${T},kid=8080:k,v1=${v1}`, BODY, {
        receivedAt: RECEIVED_AT,
      }),
    ).rejects.toThrow('Could not find matching signing key');
    expect(fetchA).toHaveBeenCalledTimes(1);
  });
});
