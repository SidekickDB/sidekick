// A write that the server has acknowledged before the caller goes on.
//
// db.transact() resolves with status 'enqueued' when the session is not
// authenticated yet (or offline): the mutation is only queued in the client
// and sent once the connection is up (core's Reactor, _sendMutation). Only
// 'synced' means the server answered transact-ok, i.e. committed the write.
// A check that reads the data some other way (a backup, another browser)
// must therefore wait for the connection first and then for 'synced'.
//
// No dependencies, so the Node tests run without a built client.

function within(promise, ms, what, cleanup = () => {}) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`timed out after ${ms} ms: ${what}`)),
        ms,
      );
    }),
  ]).finally(() => {
    clearTimeout(timer);
    cleanup();
  });
}

// Resolves once the session is authenticated.
export function waitForConnection(db, timeoutMs) {
  if (db._reactor?.status === 'authenticated') return Promise.resolve();
  let unsubscribe;
  const connected = new Promise((resolve) => {
    unsubscribe = db.subscribeConnectionStatus((status) => {
      if (status === 'authenticated') resolve();
    });
  });
  return within(connected, timeoutMs, 'the session to connect', () =>
    unsubscribe?.(),
  );
}

// Transacts once the session is connected and throws unless the server
// acknowledged the write.
export async function transactOnServer(db, chunks, timeoutMs, what) {
  await waitForConnection(db, timeoutMs);
  const result = await within(db.transact(chunks), timeoutMs, what);
  if (result?.status !== 'synced') {
    throw new Error(
      `${what}: transact resolved with status ${result?.status}, not synced: the server has not acknowledged the write`,
    );
  }
  return result;
}
