// SidekickDB: billing in the dashboard follows the server. The same
// self-hosted build serves a server with billing off (the included plans) and
// one with Stripe billing on, so the Billing tabs, the Upgrade buttons and the
// links to them are shown from the billing response's `billing-enabled`, not
// from the build. Checkout opens the Checkout Session's url, which needs no
// Stripe.js and no publishable key.
import { isSelfHosted } from './config';
import { jsonFetch } from './fetch';

type BillingResponse = {
  data?: { 'billing-enabled'?: boolean } | null;
};

// A build that is not self-hosted shows billing as before. A self-hosted
// build shows it only once the server has said that billing is on: not while
// the response loads and not when the request fails.
export function billingShown(billing: BillingResponse | undefined): boolean {
  return !isSelfHosted || billing?.data?.['billing-enabled'] === true;
}

function post(path: string, token: string) {
  return jsonFetch(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });
}

// Creates a Checkout Session on the server and sends the browser to it.
export async function openCheckout(path: string, token: string) {
  const session = await post(path, token);
  if (!session?.url) {
    throw new Error('Failed to create checkout session');
  }
  window.location.assign(session.url);
}

// Creates a customer portal session on the server and opens it in a new tab.
export async function openPortal(path: string, token: string) {
  const session = await post(path, token);
  if (!session?.url) {
    throw new Error('Failed to create portal session');
  }
  window.open(session.url, '_blank');
}
