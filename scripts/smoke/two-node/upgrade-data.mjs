// Data that must survive an upgrade, for run.mjs --upgrade-from.
//
//   node scripts/smoke/two-node/upgrade-data.mjs write --url <node> --file <f>
//   node scripts/smoke/two-node/upgrade-data.mjs read --url <node> --file <f>
//
// write: creates an app, writes items to it through a @sidekickdb/core
// session, reads them back through a second session, and saves the app id
// and the items to <f>.
// read: queries the app saved in <f> through a new session on <node> and
// checks that it returns the same items. The output's `trace` lists what
// each session received (see below).
// Prints one JSON object. Exits 1 if a step fails.

import fs from "node:fs";
import { performance } from "node:perf_hooks";
import { parseArgs } from "node:util";
import {
  core,
  createApp,
  openDb,
  withTimeout,
} from "../../bench/self-hosted/client.mjs";

const {
  positionals: [mode],
  values: args,
} = parseArgs({
  allowPositionals: true,
  options: {
    url: { type: "string" },
    file: { type: "string" },
    "timeout-ms": { type: "string", default: "30000" },
  },
});
const url = args.url.replace(/\/+$/, "");
const timeoutMs = Number(args["timeout-ms"]);

// Every message the session gets from the server and every result the
// query callback sees, with the milliseconds since the session opened, so a
// failure (or a first result that differs from the later ones) shows which
// message gave it: `triples` counts the rows of an add-query-ok or
// refresh-ok, `attrs` the attributes an init-ok sent.
const trace = [];

function countRows(v) {
  if (Array.isArray(v)) return v.reduce((n, x) => n + countRows(x), 0);
  if (!v || typeof v !== "object") return 0;
  let n = Array.isArray(v["join-rows"]) ? v["join-rows"].length : 0;
  for (const [k, x] of Object.entries(v))
    if (k !== "join-rows") n += countRows(x);
  return n;
}

function traced(db, session) {
  const t0 = performance.now();
  const ms = () => Math.round(performance.now() - t0);
  const reactor = db._reactor;
  const receive = reactor._handleReceive.bind(reactor);
  reactor._handleReceive = (connId, msg) => {
    const e = { session, ms: ms(), op: msg?.op };
    if (msg?.op === "init-ok") e.attrs = msg.attrs?.length;
    if (msg?.op === "add-query-ok" || msg?.op === "refresh-ok") {
      e.triples = countRows(msg.result ?? msg.computations);
      e.processed_tx_id = msg["processed-tx-id"];
    }
    trace.push(e);
    return receive(connId, msg);
  };
  return { db, session, ms };
}

// Resolves once the query returns exactly `want`, and records every result
// before it (see `trace`). On a timeout it names the last result.
function query({ db, session, ms }, want) {
  let last = null;
  return withTimeout(
    new Promise((resolve, reject) => {
      db.subscribeQuery({ items: {} }, (resp) => {
        if (resp.error) reject(new Error(JSON.stringify(resp.error)));
        if (!resp.data) return;
        last = sorted(resp.data.items);
        trace.push({ session, ms: ms(), callback_items: last.length });
        if (JSON.stringify(last) === JSON.stringify(want)) resolve(last);
      });
    }),
    timeoutMs,
    `query items on ${url}`,
  ).catch((e) => {
    throw new Error(`${e.message}; last result ${JSON.stringify(last)}`);
  });
}

const sorted = (items) =>
  items
    .map(({ id, label, seq }) => ({ id, label, seq }))
    .sort((a, b) => a.seq - b.seq);

const result = { mode, url };
let db;
try {
  if (mode === "write") {
    const app = await createApp(url, { title: "upgrade-check" });
    db = openDb(url, app.id, "upgrade-write");
    const items = [0, 1, 2, 3, 4].map((seq) => ({
      id: core.id(),
      label: `written before the upgrade ${seq}`,
      seq,
    }));
    await withTimeout(
      db.transact(items.map(({ id, ...rest }) => db.tx.items[id].update(rest))),
      timeoutMs,
      `transact on ${url}`,
    );
    // A second session reads what the server stored, not the first
    // session's own pending changes.
    const check = openDb(url, app.id, "upgrade-write-check");
    try {
      await query(traced(check, "write-check"), items);
    } finally {
      check.shutdown();
    }
    fs.writeFileSync(args.file, JSON.stringify({ app_id: app.id, items }));
    Object.assign(result, { app_id: app.id, items: items.length });
  } else if (mode === "read") {
    const saved = JSON.parse(fs.readFileSync(args.file, "utf8"));
    db = openDb(url, saved.app_id, `upgrade-read-${Date.now()}`);
    result.app_id = saved.app_id;
    result.items = (await query(traced(db, "read"), saved.items)).length;
  } else {
    throw new Error(`unknown mode ${mode}: write or read`);
  }
  result.ok = true;
} catch (e) {
  result.ok = false;
  result.error = String(e.message ?? e);
}
db?.shutdown();
result.trace = trace;
console.log(JSON.stringify(result));
process.exit(result.ok ? 0 : 1);
