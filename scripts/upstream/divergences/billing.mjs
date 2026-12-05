export default {
  title: "Billing with the operator's own Stripe account",
  resolve:
    "Keep the SIDEKICK_STRIPE_* settings in server/src/sidekick/config.clj, the start that stops on a partial set, " +
    "the 404 on /hooks/stripe when billing is off and the log-and-mail notices in stripe_webhook.clj. Take upstream's " +
    "changes to the billing logic itself; move a Stripe call it adds in dash/routes.clj into stripe.clj. Replace a price " +
    "id, coupon id, publishable key or Stripe config key upstream adds with a setting. server/test/sidekick/billing_test.clj must pass.",
};
