import { describe, expect, test } from 'vitest';
import { serverVerifiedSender } from '../lib/senderVerification';

describe('serverVerifiedSender', () => {
  test('reads the server key of the sender-verification response', () => {
    expect(serverVerifiedSender({ server: { 'verified?': true } })).toBe(true);
    expect(serverVerifiedSender({ server: { 'verified?': false } })).toBe(
      false,
    );
  });

  test('a sender the server has no record for counts as verified', () => {
    expect(serverVerifiedSender({ server: { 'verified?': null } })).toBe(true);
  });

  test('a response from a server of another release is not verified', () => {
    expect(serverVerifiedSender({} as any)).toBe(false);
    expect(
      serverVerifiedSender({
        ['inst' + 'ant']: { 'verified?': true },
      } as any),
    ).toBe(false);
  });

  test('nothing loaded yet', () => {
    expect(serverVerifiedSender(undefined)).toBe(true);
  });
});
