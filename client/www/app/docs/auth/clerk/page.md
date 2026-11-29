---
nextjs:
  metadata:
    title: 'Clerk'
    description: "How to integrate Clerk's auth flow with SidekickDB."
---

SidekickDB supports auth with Clerk.

## Setup

**Step 1: Configure Clerk**

Go to your Clerk dashboard, navigate to [`Sessions`](https://dashboard.clerk.com/last-active?path=sessions), then click the `Edit` button in the `Customize session token` section.

Add the email and email_verified claims to your session token:

```json {% showCopy=true %}
{
  "email": "{{user.primary_email_address}}",
  "email_verified": "{{user.email_verified}}"
}
```

You can have additional claims as long as the `email` claim is set to `{{user.primary_email_address}}` and the `email_verified` claim is set to `{{user.email_verified}}`.

![Clerk token form](/img/docs/clerk-token-form.png)

**Step 2: Get your Clerk Publishable key**

On the Clerk dashboard, navigate to [`API keys`](https://dashboard.clerk.com/last-active?path=api-keys), then copy the `Publishable key`. It should start with `pk_`.

**Step 3: Register your Clerk Publishable key with your SidekickDB app**

{% setup-paths %}

{% dashboard-path %}

From the {% blank-link href="/dash?s=main&t=auth" label="Auth" /%} tab on the SidekickDB dashboard, add a new Clerk client with the publishable key you copied.

{% /dashboard-path %}

{% terminal-path %}

```shell
npx @sidekickdb/cli@latest auth client add \
  --type clerk --name clerk --publishable-key <publishable-key>
```

{% /terminal-path %}

{% /setup-paths %}

## Usage

Use Clerk's `getToken` helper to get a session JWT for your signed-in user. Then call SidekickDB's `db.auth.signInWithIdToken` with the JWT and the client name you set on the SidekickDB dashboard.

When you call `db.auth.signInWithIdToken`, SidekickDB will verify that the JWT was signed by your Clerk app. If verified, SidekickDB will use the email in the JWT's claims to look up your user or create a new one and create a long-lived session. Be sure to call SidekickDB's `db.auth.signOut` when you want to sign the user out.

Here is a full example using Clerk's Next.js library:

```javascript {% showCopy=true %}
'use client';

import {
  useAuth,
  ClerkProvider,
  SignInButton,
  SignedIn,
  SignedOut,
} from '@clerk/nextjs';
import { init } from '@sidekickdb/react';
import { useEffect } from 'react';

// SidekickDB app
const APP_ID = '__APP_ID__';

const db = init({ apiURI: '__API_URI__', appId: APP_ID });

// Use the clerk client name you set in the SidekickDB dashboard auth tab
const CLERK_CLIENT_NAME = 'REPLACE_ME';

function ClerkSignedInComponent() {
  const { getToken, signOut } = useAuth();

  const signInToSidekickWithClerkToken = async () => {
    // getToken gets the jwt from Clerk for your signed in user.
    const idToken = await getToken();

    if (!idToken) {
      // No jwt, can't sign in to SidekickDB
      return;
    }

    // Create a long-lived session with SidekickDB for your clerk user
    // It will look up the user by email or create a new user with
    // the email address in the session token.
    db.auth.signInWithIdToken({
      clientName: CLERK_CLIENT_NAME,
      idToken: idToken,
    });
  };

  useEffect(() => {
    signInToSidekickWithClerkToken();
  }, []);

  const { isLoading, user, error } = db.useAuth();

  if (isLoading) {
    return <div>Loading...</div>;
  }
  if (error) {
    return <div>Error signing in to SidekickDB! {error.message}</div>;
  }
  if (user) {
    return (
      <div>
        <p>Signed in with SidekickDB through Clerk!</p>{' '}
        <button
          onClick={() => {
            // First sign out of SidekickDB to clear the SidekickDB session.
            db.auth.signOut().then(() => {
              // Then sign out of Clerk to clear the Clerk session.
              signOut();
            });
          }}
        >
          Sign out
        </button>
      </div>
    );
  }
  return (
    <div>
      <button onClick={signInToSidekickWithClerkToken}>
        Sign in to SidekickDB
      </button>
    </div>
  );
}

function App() {
  return (
    <ClerkProvider>
      <SignedOut>
        <SignInButton />
      </SignedOut>
      <SignedIn>
        <ClerkSignedInComponent />
      </SignedIn>
    </ClerkProvider>
  );
}

export default App;
```
