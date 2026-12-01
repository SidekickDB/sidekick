import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import Reactor from '../../src/Reactor';
import { SSEConnection } from '../../src/Connection';
import uuid from '../../src/utils/id';

const broadcast = (i: number) => ({
  op: 'server-broadcast',
  'room-id': 'r',
  topic: 't',
  data: { data: { i } },
});
const batch = [broadcast(0), broadcast(1), broadcast(2)];

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

// Handles every message, and throws on the one with i = 1.
function throwingHandler(seen: number[]) {
  return (msg: any) => {
    seen.push(msg.data.data.i);
    if (msg.data.data.i === 1) throw new Error('callback failed');
  };
}

// A reactor whose current transport is `transport`, with one topic callback
// in room r that throws on the message with i = 1.
function reactorWithTopicCallback(seen: number[]) {
  const reactor = new Reactor({ appId: uuid() }) as any;
  const transport = { id: 'ws_test', type: 'ws' };
  reactor._transport = transport;
  reactor._broadcastSubs = {
    r: {
      t: [(data: { i: number }) => throwingHandler(seen)({ data: { data } })],
    },
  };
  return { reactor, transport };
}

test('a WebSocket array frame: a throwing callback does not drop the rest', () => {
  const seen: number[] = [];
  const { reactor, transport } = reactorWithTopicCallback(seen);

  reactor._transportOnMessage({ target: transport, message: batch });

  expect(seen).toEqual([0, 1, 2]);
  expect(() => vi.runAllTimers()).toThrow('callback failed');
});

test('a WebSocket single frame still throws synchronously', () => {
  const seen: number[] = [];
  const { reactor, transport } = reactorWithTopicCallback(seen);

  expect(() =>
    reactor._transportOnMessage({ target: transport, message: broadcast(1) }),
  ).toThrow('callback failed');
  expect(seen).toEqual([1]);
  expect(vi.getTimerCount()).toBe(0);
});

class FakeEventSource {
  static OPEN = 1;
  static CONNECTING = 0;
  static CLOSED = 2;
  static last: FakeEventSource;
  url: string;
  readyState = 1;
  onopen: any = null;
  onmessage: any = null;
  onerror: any = null;
  constructor(url: string) {
    this.url = url;
    FakeEventSource.last = this;
  }
  close() {}
}

function sseConnection(seen: number[]) {
  const conn = new SSEConnection(FakeEventSource as any, 'http://sse.test');
  const handle = throwingHandler(seen);
  conn.onmessage = (e) => handle(e.message);
  return conn;
}

test('an SSE array frame: a throwing message does not drop the rest', () => {
  const seen: number[] = [];
  const conn = sseConnection(seen);

  FakeEventSource.last.onmessage({ data: JSON.stringify(batch) });

  expect(seen).toEqual([0, 1, 2]);
  expect(() => vi.runOnlyPendingTimers()).toThrow('callback failed');
  conn.close();
});

test('an SSE single frame still throws synchronously', () => {
  const seen: number[] = [];
  const conn = sseConnection(seen);

  expect(() =>
    FakeEventSource.last.onmessage({ data: JSON.stringify(broadcast(1)) }),
  ).toThrow('callback failed');
  expect(seen).toEqual([1]);
  conn.close();
});
