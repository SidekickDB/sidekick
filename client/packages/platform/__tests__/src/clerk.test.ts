import { describe, expect, test } from 'vitest';

import { clerkDomainFromPublishableKey } from '../../src/clerk';

describe('clerkDomainFromPublishableKey', () => {
  test('extracts the domain from a Clerk publishable key', () => {
    expect(
      clerkDomainFromPublishableKey(
        'pk_test_ZXhhbXBsZS0xMi5jbGVyay5hY2NvdW50cy5kZXYk',
      ),
    ).toBe('example-12.clerk.accounts.dev');
  });
});
