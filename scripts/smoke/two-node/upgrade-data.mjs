// Data that must survive an upgrade, for run.mjs --upgrade-from.
//
//   node scripts/smoke/two-node/upgrade-data.mjs write --url <node> --file <f>
//   node scripts/smoke/two-node/upgrade-data.mjs read --url <node> --file <f>
//
// write: creates an app, writes items to it through a @sidekickdb/core
// session, reads them back through a second session, and saves the app id and the items to <f>.
// read: queries the app saved in <f> through a new session on <node> (a
// server of the new release) and checks that it returns the same items.
// Prints one JSON object. Exits 1 if a step fails.

import fs from "node:fs";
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

// Resolves once the query returns exactly `want`. A session's first result
// can come before the server's (an empty local one), so it waits for later
// ones too, and on a timeout names the last result it got.
function query(db, want) {
  let last = null;
  return withTimeout(
    new Promise((resolve, reject) => {
      db.subscribeQuery({ items: {} }, (resp) => {
        if (resp.error) reject(new Error(JSON.stringify(resp.error)));
        if (!resp.data) return;
        last = sorted(resp.data.items);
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
      await query(check, items);
    } finally {
      check.shutdown();
    }
    fs.writeFileSync(args.file, JSON.stringify({ app_id: app.id, items }));
    Object.assign(result, { app_id: app.id, items: items.length });
  } else if (mode === "read") {
    const saved = JSON.parse(fs.readFileSync(args.file, "utf8"));
    db = openDb(url, saved.app_id, "upgrade-read");
    result.app_id = saved.app_id;
    result.items = (await query(db, saved.items)).length;
  } else {
    throw new Error(`unknown mode ${mode}: write or read`);
  }
  result.ok = true;
} catch (e) {
  result.ok = false;
  result.error = String(e.message ?? e);
}
db?.shutdown();
console.log(JSON.stringify(result));
process.exit(result.ok ? 0 : 1);
