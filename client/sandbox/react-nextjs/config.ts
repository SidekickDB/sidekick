// SidekickDB: always the local server; no prodBackend switch to upstream's
// hosted service.
const localPort = process.env.NEXT_PUBLIC_LOCAL_SERVER_PORT || '8888';

const config = {
  apiURI: `http://localhost:${localPort}`,
  websocketURI: `ws://localhost:${localPort}/runtime/session`,

  appId: process.env.NEXT_PUBLIC_SIDEKICK_APP_ID!,
  devtool: true,
};

export default config;
