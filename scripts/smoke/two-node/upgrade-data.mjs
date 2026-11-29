// Data that must survive an upgrade, for run.mjs --upgrade-from.
//
//   node scripts/smoke/two-node/upgrade-data.mjs write --url <node> --file <f>
//   node scripts/smoke/two-node/upgrade-data.mjs read --url <node> --file <f>
//
// write: creates an app, writes items to it through a @sidekickdb/core
// session, reads them back, and saves the app id and the items to <f>.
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

function query(db) {
  return withTimeout(
    new Promise((resolve, reject) => {
      db.subscribeQuery({ items: {} }, (resp) => {
        if (resp.error) reject(new Error(JSON.stringify(resp.error)));
        else if (resp.data) resolve(resp.data.items);
      });
    }),
    timeoutMs,
    `query items on ${url}`,
  );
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
    const read = sorted(await query(db));
    if (JSON.stringify(read) !== JSON.stringify(items))
      throw new Error(`read back ${JSON.stringify(read)}`);
    fs.writeFileSync(args.file, JSON.stringify({ app_id: app.id, items }));
    Object.assign(result, { app_id: app.id, items: items.length });
  } else if (mode === "read") {
    const saved = JSON.parse(fs.readFileSync(args.file, "utf8"));
    db = openDb(url, saved.app_id, "upgrade-read");
    const read = sorted(await query(db));
    result.app_id = saved.app_id;
    result.items = read.length;
    if (JSON.stringify(read) !== JSON.stringify(saved.items))
      throw new Error(
        `expected ${JSON.stringify(saved.items)}, got ${JSON.stringify(read)}`,
      );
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
