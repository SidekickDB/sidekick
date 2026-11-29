// SidekickDB: the CLI reads this server's verification of a custom sender
// from the `server` key of the sender-verification response.
import { describe, expect, test, vi } from 'vitest';
import { Effect, Exit } from 'effect';
import { decodeVerification } from '../src/lib/email.ts';

vi.mock('../src/index.ts', () => ({}));

describe('decodeVerification', () => {
  test('reads the server key', async () => {
    const v = await Effect.runPromise(
      decodeVerification({ server: { 'verified?': true }, verification: null }),
    );
    expect(v.server['verified?']).toBe(true);
  });

  test('a response from a server of another release names the cause', async () => {
    // The key upstream used, spelled in two parts so that the rename rules
    // leave this old-release response alone.
    const exit = await Effect.runPromiseExit(
      decodeVerification({
        ['inst' + 'ant']: { 'verified?': true },
        verification: null,
      }),
    );
    expect(Exit.isFailure(exit)).toBe(true);
    const message = Exit.isFailure(exit) ? JSON.stringify(exit.cause) : '';
    expect(message).toMatch(/same release as the server/);
    expect(message).not.toMatch(/ParseError/);
  });
});
