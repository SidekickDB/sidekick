// SidekickDB: what the published tarball holds. The package is copied
// (without node_modules), the release script adds LICENSE.md and NOTICE to the
// copy as it does when it packs (client/scripts/sidekick-release-npm.mjs), and
// `npm pack --dry-run` lists it. Needs a build first (`pnpm build`), as CI
// runs the tests after `pnpm build-packages`.
import { execFileSync } from 'child_process';
import fs from 'fs';
import { createRequire } from 'module';
import os from 'os';
import path from 'path';
import { afterAll, beforeAll, expect, test } from 'vitest';

const pkg = path.resolve(__dirname, '../..');
const repo = path.resolve(pkg, '../../..');
const releaseScript = path.join(
  repo,
  'client/scripts/sidekick-release-npm.mjs',
);

let dir: string;
let files: string[];

beforeAll(async () => {
  if (!fs.existsSync(path.join(pkg, 'dist/index.js')))
    throw new Error('no dist/index.js: run `pnpm build` in the package first');
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sidekick-components-pack-'));
  fs.cpSync(pkg, dir, {
    recursive: true,
    filter: (src) => path.basename(src) !== 'node_modules',
  });
  const { addLicenceFiles } = await import(releaseScript);
  addLicenceFiles([{ dir, file: path.join(dir, 'package.json') }], repo);
  const out = execFileSync(
    'npm',
    ['pack', '--dry-run', '--json', '--ignore-scripts'],
    {
      cwd: dir,
      encoding: 'utf8',
      // Without the settings pnpm passes down, which npm does not know.
      env: {
        ...Object.fromEntries(
          Object.entries(process.env).filter(
            ([k]) => !k.toLowerCase().startsWith('npm_config_'),
          ),
        ),
        npm_config_update_notifier: 'false',
      },
    },
  );
  files = JSON.parse(out)[0].files.map((f: { path: string }) => f.path);
});

afterAll(() => {
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

test('the tarball holds dist, the manifest, README and the licence files only', () => {
  const allowed = (f: string) =>
    ['package.json', 'README.md', 'LICENSE.md', 'NOTICE'].includes(f) ||
    (f.startsWith('dist/') && !/(^|\/)__tests__\/|\.test\./.test(f));
  expect(files.filter((f) => !allowed(f))).toEqual([]);
  for (const f of ['package.json', 'README.md', 'LICENSE.md', 'NOTICE'])
    expect(files).toContain(f);
});

test('everything package.json points to is in the tarball', () => {
  const json = JSON.parse(
    fs.readFileSync(path.join(pkg, 'package.json'), 'utf8'),
  );
  const targets: string[] = [json.main, json.types];
  const walk = (v: unknown) => {
    if (typeof v === 'string') targets.push(v);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(json.exports);
  for (const t of targets) expect(files).toContain(t.replace(/^\.\//, ''));
  // The stylesheet StyleMe loads lazily into its shadow root.
  expect(files.some((f) => /^dist\/style\.css\d*\.js$/.test(f))).toBe(true);
});

test('every bundled dependency has its licence beside it', () => {
  const vendored = new Set(
    files
      .filter((f) => f.startsWith('dist/vendor/'))
      .map((f) => f.split('/')[2]),
  );
  expect([...vendored]).toEqual(['prism-react-renderer']);
  for (const name of vendored)
    expect(files).toContain(`dist/vendor/${name}/LICENSE`);
});

test("prism-react-renderer's and Prism's MIT notices ship with it", () => {
  const installed = path.dirname(
    createRequire(path.join(pkg, 'package.json')).resolve(
      'prism-react-renderer/package.json',
    ),
  );
  const { version } = JSON.parse(
    fs.readFileSync(path.join(installed, 'package.json'), 'utf8'),
  );
  const lf = (s: string) => s.replace(/\r\n/g, '\n').trim();
  const shipped = lf(
    fs.readFileSync(
      path.join(dir, 'dist/vendor/prism-react-renderer/LICENSE'),
      'utf8',
    ),
  );
  expect(shipped).toContain(`prism-react-renderer ${version} `);
  expect(shipped).toContain(
    lf(fs.readFileSync(path.join(installed, 'LICENSE'), 'utf8')),
  );
  expect(shipped).toContain('Copyright (c) 2012 Lea Verou');
  expect(fs.readFileSync(path.join(dir, 'NOTICE'), 'utf8')).toContain(
    'dist/vendor/prism-react-renderer/',
  );
});

test('the Solid Glass and shadcn/ui licences ship beside their compiled code', () => {
  for (const [shipped, source] of [
    ['dist/styles/solid-glass/LICENSE', 'src/styles/solid-glass/LICENSE'],
    ['dist/components/shadcn/ui/LICENSE', 'src/components/shadcn/ui/LICENSE'],
  ]) {
    expect(files).toContain(shipped);
    expect(
      fs
        .readFileSync(path.join(dir, shipped))
        .equals(fs.readFileSync(path.join(pkg, source))),
      shipped,
    ).toBe(true);
  }
});

test("Tailwind CSS's, tw-animate-css's and @tailwindcss/forms's MIT notices ship with the stylesheet", () => {
  const lf = (s: string) => s.replace(/\r\n/g, '\n').trim();
  for (const [name, shipped, copyright] of [
    [
      'tailwindcss',
      'dist/licenses/tailwindcss/LICENSE',
      'Copyright (c) Tailwind Labs, Inc.',
    ],
    [
      'tw-animate-css',
      'dist/licenses/tw-animate-css/LICENSE',
      'Copyright (c) 2025 Wombosvideo',
    ],
    [
      '@tailwindcss/forms',
      'dist/licenses/tailwindcss-forms/LICENSE',
      'Copyright (c) Tailwind Labs, Inc.',
    ],
  ]) {
    // The package's own devDependency (tw-animate-css does not export its
    // package.json).
    const installed = path.join(pkg, 'node_modules', name);
    const { version } = JSON.parse(
      fs.readFileSync(path.join(installed, 'package.json'), 'utf8'),
    );
    expect(files).toContain(shipped);
    const text = lf(fs.readFileSync(path.join(dir, shipped), 'utf8'));
    expect(text).toContain(`${name} ${version} `);
    expect(text).toContain(
      lf(fs.readFileSync(path.join(installed, 'LICENSE'), 'utf8')),
    );
    expect(text).toContain(copyright);
    expect(fs.readFileSync(path.join(dir, 'NOTICE'), 'utf8')).toContain(
      path.dirname(shipped) + '/',
    );
  }
});

test('no source maps ship: src/, where they would point, does not', () => {
  expect(files.filter((f) => f.endsWith('.map'))).toEqual([]);
  for (const f of files.filter((f) => /\.(c?js|d\.c?ts|css)$/.test(f)))
    expect(fs.readFileSync(path.join(dir, f), 'utf8'), f).not.toMatch(
      /[#@] sourceMappingURL=/,
    );
});

// The relative imports of the shipped declarations with extension `ext`
// (`.d.ts` or `.d.cts`) that do not name a shipped declaration of the same
// kind by its JavaScript file name (`.js` or `.cjs`).
function badImports(ext: string, js: string) {
  const bad: string[] = [];
  for (const f of files.filter((f) => f.endsWith(ext))) {
    const text = fs.readFileSync(path.join(dir, f), 'utf8');
    for (const [, spec] of text.matchAll(
      /(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)['"](\.\.?(?:\/[^'"]*)?)['"]/g,
    )) {
      const target = path.posix.join(path.posix.dirname(f), spec);
      if (
        !spec.endsWith(js) ||
        !files.includes(target.slice(0, -js.length) + ext)
      )
        bad.push(`${f}: ${spec}`);
    }
  }
  return bad;
}

test('every relative import in the declarations names a declaration that ships', () => {
  // TypeScript's node16 and nodenext resolution needs the file name.
  expect(files).toContain('dist/index.d.ts');
  expect(badImports('.d.ts', '.js')).toEqual([]);
});

test('the require condition has CommonJS declarations, a twin of each', () => {
  const json = JSON.parse(
    fs.readFileSync(path.join(pkg, 'package.json'), 'utf8'),
  );
  const { import: esm, require: cjs } = json.exports['.'];
  expect(Object.keys(esm)[0]).toBe('types');
  expect(Object.keys(cjs)[0]).toBe('types');
  expect(esm.types).toBe('./dist/index.d.ts');
  expect(cjs.types).toBe('./dist/index.d.cts');
  expect(files).toContain('dist/index.d.cts');
  const dts = files.filter((f) => f.endsWith('.d.ts'));
  const dcts = files.filter((f) => f.endsWith('.d.cts'));
  expect(
    dts.filter((f) => !dcts.includes(f.replace(/\.d\.ts$/, '.d.cts'))),
  ).toEqual([]);
  expect(
    dcts.filter((f) => !dts.includes(f.replace(/\.d\.cts$/, '.d.ts'))),
  ).toEqual([]);
  expect(badImports('.d.cts', '.cjs')).toEqual([]);
});
