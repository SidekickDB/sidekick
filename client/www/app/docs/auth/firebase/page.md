---
nextjs:
  metadata:
    title: 'Firebase Auth'
    description: "How to integrate Firebase's auth flow with SidekickDB."
---

SidekickDB supports delegating auth to Firebase Auth.

## Setup

**Step 1: Get your Firebase Project ID**

On the [Firebase dashboard](https://console.firebase.google.com/), open your project and navigate to `Project Overview` > `⚙` > `Project Settings`, then copy the `Project ID`.

**Step 2: Register your Firebase Project ID with your SidekickDB app**

{% setup-paths %}

{% dashboard-path %}

From the {% blank-link href="/dash?s=main&t=auth" label="Auth" /%} tab on the SidekickDB dashboard, add a new Firebase client with the Project ID you copied.

{% /dashboard-path %}

{% terminal-path %}

```shell
npx @sidekickdb/cli@latest auth client add \
  --type firebase --name firebase --project-id <project-id>
```

{% /terminal-path %}

{% /setup-paths %}

## Usage

Use Firebase's `getIdToken` helper to get a JWT for your signed-in user. Then call SidekickDB's `db.auth.signInWithIdToken` with the JWT and the client name you set on the SidekickDB dashboard.

When you call `db.auth.signInWithIdToken`, SidekickDB will verify that the JWT was signed by your Firebase app. If verified, SidekickDB will use the email in the JWT's claims to look up your user or create a new one and create a long-lived session. Be sure to call SidekickDB's `db.auth.signOut` when you want to sign the user out.

Here is a full example:

```tsx
'use client';

import { init } from '@sidekickdb/react';
import { initializeApp } from 'firebase/app';
import {
  getAuth,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
} from 'firebase/auth';
import { useEffect, useState } from 'react';

// SidekickDB app
const APP_ID = '__APP_ID__';

const db = init({ apiURI: '__API_URI__', appId: APP_ID });

// Use the firebase client name you set in the SidekickDB dashboard auth tab
const FIREBASE_CLIENT_NAME = 'REPLACE_ME';

const firebaseConfig = {
  // Use the same Project ID you set in the SidekickDB dashboard auth tab
  projectId: 'REPLACE_ME',
  apiKey: 'REPLACE_ME',
};

const firebaseApp = initializeApp(firebaseConfig);
const firebaseAuth = getAuth(firebaseApp);

function App() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(firebaseAuth, (user) => {
      if (user) {
        user.getIdToken().then((idToken) => {
          db.auth.signInWithIdToken({
            idToken,
            clientName: FIREBASE_CLIENT_NAME,
          });
        });
      } else {
        db.auth.signOut();
      }
    });
    return () => unsubscribe();
  }, []);

  const handleSignIn = async (e) => {
    e.preventDefault();
    try {
      await signInWithEmailAndPassword(firebaseAuth, email, password);
    } catch (error) {
      console.error('Sign in error:', error);
    }
  };

  const handleSignUp = async (e) => {
    e.preventDefault();
    try {
      await createUserWithEmailAndPassword(firebaseAuth, email, password);
    } catch (error) {
      console.error('Sign up error:', error);
    }
  };

  return (
    <>
      <db.SignedOut>
        <form onSubmit={handleSignIn}>
          <input
            type="email"
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <input
            type="password"
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button type="submit">Sign In</button>
          <button type="button" onClick={handleSignUp}>
            Sign Up
          </button>
        </form>
      </db.SignedOut>
      <db.SignedIn>
        <SignedInComponent />
      </db.SignedIn>
    </>
  );
}

function SignedInComponent() {
  const user = db.useUser();

  const handleSignOut = async () => {
    await firebaseAuth.signOut();
  };

  return (
    <div>
      <div>Signed in as {user.email}!</div>
      <button onClick={handleSignOut}>Sign Out</button>
    </div>
  );
}

export default App;
```
