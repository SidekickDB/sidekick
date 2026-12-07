// The `browser` smoke check: the dashboard in a real browser (Playwright
// Chromium), against the running stack. smoke.mjs runs it when given a
// Playwright server to connect to (--browser-ws); run.mjs starts one from
// the pinned Playwright image.
//
// - signs in at /dash with the one-time code from the server log;
// - creates an app with the onboarding form, waits for the dashboard to
//   show it, then opens its Sandbox tab, and checks
//   that the code editor's TypeScript worker starts and answers quick info
//   for `db.query` that only the @sidekickdb/core types give, and that its
//   JSON worker starts and finds the error in a broken document;
// - opens /_devtool?appId=<id> and checks that it shows the app's explorer;
// - records the host of every request and WebSocket, and fails on any host
//   other than the dashboard and the server.
//
// On failure it saves a screenshot to the given path.

import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
// Playwright as pinned in client/pnpm-lock.yaml, installed with the client.
const require = createRequire(
  path.resolve(here, '../../../client/packages/core/package.json'),
);

// Console messages that mean a Monaco worker could not load its code
// (pull request #113: a root-relative path cannot be resolved in a worker).
const WORKER_ERROR = /Failed to parse URL|WorkerGlobalScope/;

// Quick info that only the @sidekickdb/core types give. The default Sandbox
// code (initialSandboxValue in client/www/components/dash/Sandbox.tsx) reads
// the app's first namespace from a db.query result, here
// `const itemId = res["$files"][0]?.id;`, and the Sandbox types db.query as
// returning SideQLResponse<AppSchema, ...> from @sidekickdb/core, with
// AppSchema built from the app's attributes. When those types resolve,
// itemId is a string; with the Sandbox's fallback declarations db.query
// returns Promise<any>, and when @sidekickdb/core does not resolve
// SideQLResponse stays unresolved: in both cases itemId is any.
const SDK_TYPES_MARKER = /\bitemId: string\b/;

// Runs in the page: asks the editor's TypeScript worker for quick info on
// `db` and on `query` in the Sandbox code, and has the JSON worker validate
// the permissions model and a broken document.
async function probeEditor({ timeoutMs }) {
  const m = window.monaco;
  const within = (p, what) =>
    Promise.race([
      p,
      new Promise((_, reject) =>
        setTimeout(
          () => reject(new Error(`${what}: no answer after ${timeoutMs} ms`)),
          timeoutMs,
        ),
      ),
    ]);
  const models = m.editor.getModels();
  const ts = models.find((x) => x.uri.toString().endsWith('sandbox.ts'));
  const getTs = await within(
    m.languages.typescript.getTypeScriptWorker(),
    'monaco.languages.typescript.getTypeScriptWorker()',
  );
  const tsWorker = await within(getTs(ts.uri), 'the TypeScript worker');
  const quickInfo = async (offset, what) => {
    const info = await within(
      tsWorker.getQuickInfoAtPosition(ts.uri.toString(), offset),
      `quick info for ${what}`,
    );
    return (info?.displayParts ?? []).map((p) => p.text).join('');
  };
  const code = ts.getValue();
  const at = code.indexOf('db.query');
  const db = await quickInfo(at, 'db');
  const query = await quickInfo(at + 'db.'.length, 'db.query');
  const itemId = await quickInfo(
    code.indexOf('const itemId') + 'const '.length,
    'itemId',
  );

  const json =
    models.find((x) => x.getLanguageId() === 'json') ??
    m.editor.createModel('{}', 'json');
  const broken = m.editor.createModel('{', 'json');
  try {
    const getJson = await within(
      m.languages.json.getWorker(),
      'monaco.languages.json.getWorker()',
    );
    const jsonWorker = await within(
      getJson(json.uri, broken.uri),
      'the JSON worker',
    );
    const validate = (model) =>
      within(
        jsonWorker.doValidation(model.uri.toString()),
        `JSON validation of ${model.uri}`,
      );
    return {
      quick_info_db: db,
      quick_info_query: query,
      quick_info_item_id: itemId,
      json_model: json.uri.toString(),
      json_diagnostics: (await validate(json)).length,
      broken_json_diagnostics: (await validate(broken)).map((d) => d.message),
    };
  } finally {
    broken.dispose();
  }
}

export async function browserCheck({
  wsEndpoint,
  dashURI,
  apiURI,
  timeoutMs,
  email,
  waitForLoginCode,
  prepareApp,
  screenshot,
}) {
  const { chromium } = require('playwright');
  const allowed = new Set([new URL(dashURI).host, new URL(apiURI).host]);
  const hosts = new Set();
  const outside = [];
  const workerScripts = new Set();
  const consoleLines = [];
  const note = (url) => {
    let u;
    try {
      u = new URL(url);
    } catch {
      return;
    }
    if (!/^(https?|wss?):$/.test(u.protocol)) return;
    hosts.add(u.host);
    if (!allowed.has(u.host)) outside.push(url);
  };

  const browser = await chromium.connect(wsEndpoint, { timeout: timeoutMs });
  const context = await browser.newContext({
    viewport: { width: 1400, height: 900 },
  });
  context.setDefaultTimeout(timeoutMs);
  context.on('request', (r) => note(r.url()));
  context.on('response', (r) => {
    if (/\/monaco\/vs\/.*worker/i.test(r.url())) {
      workerScripts.add(`${r.status()} ${r.url()}`);
    }
  });
  const page = await context.newPage();
  // Page sockets only: Playwright does not report a WebSocket opened from a
  // worker. The dashboard opens none from a worker today.
  page.on('websocket', (ws) => note(ws.url()));
  // First lines only: a logged error carries its stack.
  const line = (s) => s.split('\n')[0];
  page.on('console', (msg) =>
    consoleLines.push(`${msg.type()}: ${line(msg.text())}`),
  );
  page.on('pageerror', (e) =>
    consoleLines.push(`pageerror: ${line(e.message)}`),
  );
  page.on('worker', (w) => {
    workerScripts.add(`worker ${w.url()}`);
    w.on('console', (msg) =>
      consoleLines.push(`worker ${msg.type()}: ${line(msg.text())}`),
    );
  });

  const observed = () => ({
    hosts: [...hosts].sort(),
    worker_scripts: [...workerScripts],
  });
  // Milliseconds per step, and the step a failure happened in.
  const steps = {};
  let step = null;
  let stepStart = Date.now();
  const mark = (name) => {
    if (step) steps[step] = Date.now() - stepStart;
    step = name;
    stepStart = Date.now();
  };

  try {
    mark('sign in');
    await page.goto(`${dashURI}/dash`);
    await page.getByPlaceholder('Enter your email address').fill(email);
    const since = new Date().toISOString();
    await page.getByRole('button', { name: 'Send Code' }).click();
    const code = await waitForLoginCode(since);
    await page.getByPlaceholder('Your code').fill(code);
    await page.getByRole('button', { name: 'Verify Code' }).click();
    // A new user without apps is sent to the onboarding page.
    await page.waitForURL(/\/dash\/onboarding/);
    const token = await page.evaluate(
      () => JSON.parse(localStorage.getItem('@AUTH') ?? '{}').token,
    );
    if (!token) throw new Error('signed in, but no token in localStorage');

    mark('app in the dashboard');
    const title = `smoke-browser-${Date.now()}`;
    await page.getByPlaceholder('Name your app').fill(title);
    await page.getByRole('button', { name: "Let's build!" }).click();
    await page.getByRole('heading', { name: title }).waitFor();
    const app = await prepareApp(token, title);

    mark('sandbox editor');
    await page.goto(`${dashURI}/dash?s=main&app=${app.id}&t=sandbox`);
    // The Sandbox code is in the editor and unchanged since the last poll,
    // and the @sidekickdb/core types are registered (the last step of the
    // editor's set-up). The code is checked below, so that a changed default
    // is reported by name rather than as a timeout here.
    await page.waitForFunction(
      () => {
        const code = window.monaco?.editor
          .getModels()
          .find((m) => m.uri.toString().endsWith('sandbox.ts'))
          ?.getValue();
        const settled = !!code && code === window.__sandboxCodeLastPoll;
        window.__sandboxCodeLastPoll = code;
        return (
          settled &&
          Object.keys(
            window.monaco.languages.typescript.typescriptDefaults.getExtraLibs(),
          ).some((f) => f.includes('@sidekickdb/core/'))
        );
      },
      null,
      { polling: 250 },
    );
    const sandboxCode = await page.evaluate(() =>
      window.monaco.editor
        .getModels()
        .find((m) => m.uri.toString().endsWith('sandbox.ts'))
        .getValue(),
    );
    for (const probe of ['db.query', 'const itemId']) {
      if (!sandboxCode.includes(probe)) {
        throw new Error(
          `the default Sandbox code (initialSandboxValue in client/www/components/dash/Sandbox.tsx) has no ${JSON.stringify(probe)}, which the quick info probe looks up`,
        );
      }
    }
    // A change of compiler options restarts the TypeScript worker, and a
    // request to the stopped one is never answered; the app's schema types
    // are added a moment after the editor loads. So ask again until the
    // quick info shows the SDK types, but stop at once on a worker that
    // cannot load its code.
    const deadline = Date.now() + timeoutMs;
    let editor;
    for (let attempt = 1; ; attempt++) {
      try {
        editor = await page.evaluate(probeEditor, { timeoutMs: 10_000 });
        editor.attempts = attempt;
        if (SDK_TYPES_MARKER.test(editor.quick_info_item_id)) break;
      } catch (e) {
        const workerError = consoleLines.find((l) => WORKER_ERROR.test(l));
        if (workerError) {
          throw new Error(`a Monaco worker could not load: ${workerError}`);
        }
        if (Date.now() > deadline) throw e;
      }
      if (Date.now() > deadline) {
        throw new Error(
          `quick info ${JSON.stringify(editor.quick_info_item_id)} does not match ${SDK_TYPES_MARKER}: the @sidekickdb/core types did not resolve (db.query: ${JSON.stringify(editor.quick_info_query)})`,
        );
      }
      await page.waitForTimeout(500);
    }
    if (!/\bdb\b/.test(editor.quick_info_db)) {
      throw new Error(
        `quick info for db: ${JSON.stringify(editor.quick_info_db)}`,
      );
    }
    // A broken document must get diagnostics: the JSON worker parses.
    if (!editor.broken_json_diagnostics.length) {
      throw new Error('the JSON worker found nothing wrong with "{"');
    }
    for (const worker of ['typescript/tsWorker.js', 'json/jsonWorker.js']) {
      if (
        ![...workerScripts].some(
          (w) => w.startsWith('200 ') && w.endsWith(worker),
        )
      ) {
        throw new Error(`no 200 response for ${worker}`);
      }
    }

    mark('devtool');
    await page.goto(`${dashURI}/_devtool?appId=${app.id}`);
    // The devtool's tab bar is a tab list (Base UI tabs).
    await page.getByRole('tab', { name: 'Explorer' }).first().waitFor();
    await page.getByText(app.namespace, { exact: true }).first().waitFor();
    for (const text of [
      "Let's log you in",
      "We couldn't find your app",
      'Failed to load your app',
      'Failed to connect to the server',
    ]) {
      if (await page.getByText(text).count()) {
        throw new Error(`/_devtool shows "${text}"`);
      }
    }

    mark('checks');
    const workerErrors = consoleLines.filter((l) => WORKER_ERROR.test(l));
    if (workerErrors.length) {
      throw new Error(`worker errors in the console: ${workerErrors[0]}`);
    }
    if (outside.length) {
      throw new Error(
        `requests to hosts other than ${[...allowed].join(' and ')}: ${[...new Set(outside)].slice(0, 5).join(', ')}`,
      );
    }
    mark('done');
    return { ...editor, ...observed(), steps_ms: steps };
  } catch (e) {
    await page.screenshot({ path: screenshot, fullPage: true }).catch(() => {});
    const err = new Error(
      `${step}: ${e.message?.split('\n')[0] ?? e}` +
        ` | observed ${JSON.stringify(observed())}` +
        ` | console ${JSON.stringify(consoleLines.slice(-10))}` +
        ` | screenshot ${path.basename(screenshot)}`,
    );
    throw err;
  } finally {
    await browser.close().catch(() => {});
  }
}
