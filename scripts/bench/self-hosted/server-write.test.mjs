// server-write.mjs against a stand-in session that follows core's rule for
// transact (Reactor._sendMutation): 'enqueued' while not authenticated,
// 'synced' once the server answered.
// Run: node --test scripts/bench/self-hosted/server-write.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { transactOnServer, waitForConnection } from './server-write.mjs';

// A session that authenticates after connectMs (never when null). `server`
// holds the writes the server committed.
function session(connectMs) {
  const cbs = new Set();
  const db = {
    server: [],
    _reactor: { status: 'connecting' },
    subscribeConnectionStatus(cb) {
      cbs.add(cb);
      return () => cbs.delete(cb);
    },
    setStatus(status) {
      db._reactor.status = status;
      for (const cb of cbs) cb(status);
    },
    listeners: () => cbs.size,
    async transact(chunk) {
      if (db._reactor.status !== 'authenticated') {
        return { status: 'enqueued', eventId: 'e' };
      }
      await new Promise((r) => setTimeout(r, 5));
      db.server.push(chunk);
      return { status: 'synced', eventId: 'e' };
    },
  };
  if (connectMs !== null) {
    setTimeout(() => db.setStatus('authenticated'), connectMs);
  }
  return db;
}

test('a fresh session: a plain transact resolves before the server has the write', async () => {
  const db = session(30);
  const result = await db.transact('item');
  assert.equal(result.status, 'enqueued');
  assert.deepEqual(db.server, []);
});

test('transactOnServer waits for the connection, then for the server', async () => {
  const db = session(30);
  const result = await transactOnServer(db, 'item', 1000, 'write');
  assert.equal(result.status, 'synced');
  assert.deepEqual(db.server, ['item']);
  assert.equal(db.listeners(), 0);
});

test('an already connected session writes at once', async () => {
  const db = session(null);
  db.setStatus('authenticated');
  await transactOnServer(db, 'item', 1000, 'write');
  assert.deepEqual(db.server, ['item']);
});

test('a write that resolves enqueued fails and names the cause', async () => {
  const db = session(null);
  db.setStatus('authenticated');
  db.transact = async () => ({ status: 'enqueued', eventId: 'e' });
  await assert.rejects(
    transactOnServer(db, 'item', 1000, 'write to the app'),
    /write to the app: transact resolved with status enqueued, not synced/,
  );
});

test('a session that never connects times out without writing', async () => {
  const db = session(null);
  await assert.rejects(
    waitForConnection(db, 50),
    /timed out after 50 ms: the session to connect/,
  );
  assert.equal(db.listeners(), 0);
  await assert.rejects(transactOnServer(db, 'item', 50, 'write'), /connect/);
  assert.deepEqual(db.server, []);
});
