<!-- SidekickDB: no upstream logo; the app lives on the local backend; questions go to this repository's issues. -->
<p align="center">
  <h1 align="center">sandbox/react-nextjs</h1>
</p>

This is sandbox app to play with [@sidekickdb/react](../../packages/react/).

# Development

First, let's set up your environment. Create a SidekickDB app on your local backend, and fill out the token info in your `.env` file.

```bash
cp .env.example .env
# fill in the variables in .env
```

Once done, load [localhost:4000](http://localhost:4000), and you'll see a list of example apps.

# Setting up local https

Add `--experimental-https` to `package.json`:

```
"scripts": {
  "dev": "next dev --experimental-https -p 4000",
}
```

In `config.ts`, change

```
http://localhost:8888
```

to

```
https://dev.sidekick.localhost:8889
```

and

```
ws://localhost:8888
```

to

```
wss://dev.sidekick.localhost:8889
```

After that, client address will be https://dev.sidekick.localhost:4000

# Questions?

If you have any questions, open an issue on [GitHub](https://github.com/SidekickDB/sidekick/issues).
