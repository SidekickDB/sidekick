// SidekickDB: the dashboard reads this server's verification of a custom
// sender from the `server` key of the sender-verification response.
import { describe, expect, test, vi } from 'vitest';
import type { SidekickApp } from '@/lib/types';
import { serverVerifiedSender } from '../lib/senderVerification';

// The sender-verification response the hook's useSWR returns.
const swr = vi.hoisted(() => ({ data: undefined as unknown }));
vi.mock('swr', () => ({
  default: () => ({ data: swr.data, isValidating: false, mutate: vi.fn() }),
}));
vi.mock('swr/mutation', () => ({
  default: () => ({ trigger: vi.fn(), isMutating: false }),
}));
vi.mock('@/lib/toast', () => ({ errorToast: vi.fn(), successToast: vi.fn() }));
vi.mock('@/components/dash/auth/Email', () => ({}));

// The key upstream used, spelled in two parts so that the rename rules
// (scripts/upstream/rename.mjs) leave this old-release response alone.
const OLD_KEY = 'inst' + 'ant';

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
      serverVerifiedSender({ [OLD_KEY]: { 'verified?': true } } as any),
    ).toBe(false);
  });

  test('nothing loaded yet', () => {
    expect(serverVerifiedSender(undefined)).toBe(true);
  });
});

describe('useCustomSenderVerification', () => {
  // Renders the hook once and returns its result.
  async function hookResult(data: unknown) {
    swr.data = data;
    const React = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { useCustomSenderVerification } = await import(
      '../lib/hooks/useCustomSenderVerification'
    );
    let result: ReturnType<typeof useCustomSenderVerification> | undefined;
    function Probe() {
      result = useCustomSenderVerification({
        id: 'app-1',
        magic_code_email_template: { id: 't-1' },
      } as unknown as SidekickApp);
      return null;
    }
    renderToStaticMarkup(React.createElement(Probe));
    return result!;
  }

  // The result's field is renamed by the identifier rules; read whichever
  // name it has, so the test follows the rename.
  const verified = (r: object) =>
    Object.entries(r).find(
      ([k]) => k.endsWith('Verified') && !k.startsWith('postmark'),
    )?.[1];

  test('the server key decides', async () => {
    expect(
      verified(
        await hookResult({
          server: { 'verified?': false },
          verification: null,
        }),
      ),
    ).toBe(false);
    expect(
      verified(
        await hookResult({ server: { 'verified?': true }, verification: null }),
      ),
    ).toBe(true);
  });

  test('a response without server counts as not verified', async () => {
    expect(
      verified(
        await hookResult({
          [OLD_KEY]: { 'verified?': true },
          verification: null,
        }),
      ),
    ).toBe(false);
  });
});
