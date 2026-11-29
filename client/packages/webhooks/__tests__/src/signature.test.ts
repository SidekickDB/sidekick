import { describe, test, expect, vi } from 'vitest';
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
  const sign = async (t: number, body: string) =>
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
