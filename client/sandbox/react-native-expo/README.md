<!-- SidekickDB: no upstream logo; the app lives on the local backend; questions go to this repository's issues. -->
<p align="center">
  <h1 align="center">sandbox/react-nextjs</h1>
</p>

This is sandbox app to play with [@sidekickdb/react-native](../../packages/react-native/).

# Development

First, let's set up your environment. Create a SidekickDB app on your local backend, and fill out the token info in your `.env` file.

```bash
cp .env.example .env
# fill in the variables in .env
```

<!-- SidekickDB: the app's URL scheme is expo-sidekick. -->

The app's URL scheme is `expo-sidekick` (`app.json`). It feeds `makeRedirectUri()`
in `app/play/expo-auth-session.tsx`, so a development build's OAuth redirect is
`expo-sidekick://...`. If the OAuth client on your local server has a redirect URI
registered for the sandbox's earlier scheme, change it to `expo-sidekick://`.

With that, you can start expo:

```bash
npx expo start
```

# Questions?

If you have any questions, open an issue on [GitHub](https://github.com/SidekickDB/sidekick/issues).
