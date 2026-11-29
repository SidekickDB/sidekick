import { describe, expect, test } from 'vitest';
import { subscribeInfiniteQuery } from '../../src/infiniteQuery';

// A fake `db` whose subscribeQuery answers windowed queries (after, before,
// limit, order on `value`) from an in-memory list, the way the server does.
// The starter subscription (the one without a cursor) is driven by hand, so a
// test controls when it reports rows and when it first gets a start cursor.

type Item = { id: string; value: number };
type Cursor = [string, string, number, number];
type Sub = { q: any; cb: (resp: any) => void; active: boolean };

const cursorOf = (item: Item): Cursor => [item.id, 'value-attr', item.value, 0];

const compare = (a: Item, b: Item) =>
  a.value === b.value ? a.id.localeCompare(b.id) : a.value - b.value;

const compareToCursor = (item: Item, cursor: Cursor) =>
  compare(item, { id: cursor[0], value: cursor[2] });

function runWindow(items: Item[], $: any) {
  const desc = $.order.value === 'desc';
  const sign = desc ? -1 : 1;
  let rows = items.slice().sort((a, b) => sign * compare(a, b));
  if ($.after) {
    rows = rows.filter((item) => {
      const c = sign * compareToCursor(item, $.after);
      return $.afterInclusive ? c >= 0 : c > 0;
    });
  }
  if ($.before) {
    rows = rows.filter((item) => {
      const c = sign * compareToCursor(item, $.before);
      return $.beforeInclusive ? c <= 0 : c < 0;
    });
  }
  const hasNextPage = $.limit != null && rows.length > $.limit;
  if ($.limit != null) rows = rows.slice(0, $.limit);
  return {
    data: { items: rows },
    pageInfo: {
      items: {
        startCursor: rows[0] && cursorOf(rows[0]),
        endCursor: rows[rows.length - 1] && cursorOf(rows[rows.length - 1]),
        hasNextPage,
        hasPreviousPage: false,
      },
    },
  };
}

function makeFakeDb() {
  const subs: Sub[] = [];
  const db = {
    subscribeQuery(q: any, cb: (resp: any) => void) {
      const sub = { q, cb, active: true };
      subs.push(sub);
      return () => {
        sub.active = false;
      };
    },
  };
  const isStarter = (sub: Sub) => !sub.q.items.$.after;
  return {
    db: db as any,
    emitStarter(rows: Item[], startCursor?: Cursor) {
      const starter = subs.find(isStarter)!;
      starter.cb({
        data: { items: rows },
        pageInfo: {
          items: {
            startCursor,
            endCursor: undefined,
            hasNextPage: false,
            hasPreviousPage: false,
          },
        },
      });
    },
    emitWindows(items: Item[]) {
      for (const sub of subs.filter((s) => s.active && !isStarter(s))) {
        sub.cb(runWindow(items, sub.q.items.$));
      }
    },
  };
}

const item = (value: number): Item => ({
  id: `id-${String(value + 100).padStart(3, '0')}`,
  value,
});

describe('subscribeInfiniteQuery', () => {
  test('an item inserted before a full optimistic first page does not push its last item out', () => {
    const { db, emitStarter, emitWindows } = makeFakeDb();
    let values: number[] = [];
    subscribeInfiniteQuery(
      db,
      { items: { $: { limit: 4, order: { value: 'asc' } } } },
      (resp) => {
        values = (resp.data?.items ?? []).map((i: Item) => i.value);
      },
    );

    const page = [0, 1, 2, 3].map(item);
    const minusOne = item(-1);

    // The server answered the empty query; then 0..3 are added. The client
    // shows them from its optimistic store, without a start cursor yet.
    emitStarter([]);
    emitStarter(page);
    expect(values).toEqual([0, 1, 2, 3]);

    // -1 is added before the server refreshes the query. The refresh it then
    // sends is the first with a start cursor, and it already contains -1.
    emitStarter([minusOne, ...page.slice(0, 3)]);
    emitStarter([minusOne, ...page.slice(0, 3)], cursorOf(minusOne));
    emitWindows([minusOne, ...page]);

    expect(values).toEqual([-1, 0, 1, 2, 3]);
  });

  test('without an optimistic first page, the first page starts at the server start cursor', () => {
    const { db, emitStarter, emitWindows } = makeFakeDb();
    let resp: any;
    subscribeInfiniteQuery(
      db,
      { items: { $: { limit: 4, order: { value: 'asc' } } } },
      (r) => {
        resp = r;
      },
    );

    const items = [-1, 0, 1, 2, 3].map(item);
    emitStarter([]);
    emitStarter(items.slice(0, 4), cursorOf(items[0]));
    emitWindows(items);

    expect(resp.data.items.map((i: Item) => i.value)).toEqual([-1, 0, 1, 2]);
    expect(resp.canLoadNextPage).toBe(true);
  });
});
