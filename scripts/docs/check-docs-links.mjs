#!/usr/bin/env node
// Checks every https://sidekickdb.co/docs link that the server and the client
// packages emit against the docs pages in client/www/app/docs: the page must
// exist, and an #anchor must be the id of a heading on that page.
// Static: no install, no build, no network.
//
//   node scripts/docs/check-docs-links.mjs [--root <dir>]

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCS_DIR = 'client/www/app/docs';
const URL_PATTERN = 'https://sidekickdb\\.co/docs[A-Za-z0-9/_.#-]*';
const PATHSPECS = [
  'server/src',
  'client/packages',
  ':!client/packages/**/__tests__/**',
];

// The site gives headings their ids with @sindresorhus/slugify 2.x
// (client/www/markdoc/nodes.js, components/docs/Heading.js). That package is
// not installed where this check runs, so these are its rules for ASCII text,
// copied from slugify 2.2.1 with its defaults. Its transliteration table is
// left out: a heading with a non-ASCII character is reported instead of
// guessed (see headingIds). check-docs-links.test.mjs holds outputs of the
// real package for real headings.
function decamelize(string) {
  return string
    .replace(/([A-Z]{2,})(\d+)/g, '$1 $2')
    .replace(/([a-z\d]+)([A-Z]{2,})/g, '$1 $2')
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-rt-z\d]+)/g, '$1 $2');
}

export function slugify(string) {
  string = string.normalize().replace(/&/g, ' and ');
  // Transliteration ends by dropping diacritics, which include ^ and `.
  string = string.normalize('NFD').replace(/\p{Diacritic}/gu, '').normalize();
  string = decamelize(string).toLowerCase();
  string = string.replace(/([a-zA-Z\d]+)'([ts])(\s|$)/g, '$1$2$3');
  string = string.replace(/[^a-z\d]+/g, '-').replace(/\\/g, '');
  return string.replace(/-{2,}/g, '-').replace(/^-|-$/g, '');
}

// slugifyWithCounter from the same package, quirks included.
export function slugifyWithCounter() {
  const occurrences = new Map();
  return (string) => {
    string = slugify(string);
    if (!string) return '';
    const lower = string.toLowerCase();
    const numberless = occurrences.get(lower.replace(/(?:-\d+?)+?$/, '')) || 0;
    const counter = occurrences.get(lower);
    occurrences.set(lower, typeof counter === 'number' ? counter + 1 : 1);
    const newCounter = occurrences.get(lower) || 2;
    if (newCounter >= 2 || numberless > 2) string = `${string}-${newCounter}`;
    return string;
  };
}

// The text Markdoc renders for a heading's inline markdown.
function inlineText(source) {
  return source
    .replace(/\{%.*?%\}/g, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\*+/g, '')
    .replace(/\\(.)/g, '$1')
    .trim();
}

// Ids of the headings of one page.md, as the site renders them:
// - h2 and h3 get slugifyWithCounter(text), counted over the page in order,
//   except inside {% conditional %}, which collectHeadings skips;
// - every other heading gets an explicit {% #id %} or, when its content is
//   plain text, slugify(text) from the Heading component.
export function headingIds(markdown) {
  const ids = new Set();
  const problems = [];
  const counter = slugifyWithCounter();
  const lines = markdown.split('\n');
  let fence = null;
  let conditional = 0;
  let start = 0;
  if (lines[0]?.trim() === '---') {
    start = lines.findIndex((l, i) => i > 0 && l.trim() === '---') + 1;
  }
  for (let i = start; i < lines.length; i++) {
    const line = lines[i];
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (fence) {
      if (
        fenceMatch &&
        fenceMatch[1][0] === fence[0] &&
        fenceMatch[1].length >= fence.length
      ) {
        fence = null;
      }
      continue;
    }
    if (fenceMatch) {
      fence = fenceMatch[1];
      continue;
    }
    conditional += (line.match(/\{%\s*conditional\b/g) || []).length;
    conditional -= (line.match(/\{%\s*\/conditional\b/g) || []).length;

    const heading = line.match(/^ {0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/);
    if (!heading) continue;
    const level = heading[1].length;
    const source = heading[2];
    const text = inlineText(source);
    if (/[^\x00-\x7f]/.test(text)) {
      problems.push(
        `line ${i + 1}: heading "${text}" has a non-ASCII character; extend slugify in this script to match @sindresorhus/slugify`,
      );
      continue;
    }
    if ((level === 2 || level === 3) && conditional === 0) {
      if (text) ids.add(counter(text));
      continue;
    }
    const explicit = source.match(/\{%[^%]*#([A-Za-z0-9_-]+)[^%]*%\}/);
    if (explicit) ids.add(explicit[1]);
    else if (text && !/[`*[\]{\\]/.test(source)) ids.add(slugify(text));
  }
  return { ids, problems };
}

function isDir(path) {
  return existsSync(path) && statSync(path).isDirectory();
}

function dynamicDir(dir) {
  return readdirSync(dir).find(
    (name) => name.startsWith('[') && isDir(join(dir, name)),
  );
}

// The paths a dynamic folder serves: with `dynamicParams = false`, exactly
// the values its layout.tsx or page.tsx lists in generateStaticParams, read
// as `{ <param>: [...] }` literals. Anything else is null: the checker cannot
// tell which paths exist, so it reports the link instead of accepting it.
function staticParams(dir, name) {
  const param = name.match(/^\[{1,2}(?:\.\.\.)?([\w-]+)\]{1,2}$/)?.[1];
  for (const file of ['layout.tsx', 'page.tsx']) {
    const path = join(dir, name, file);
    if (!param || !existsSync(path)) continue;
    const source = readFileSync(path, 'utf8');
    if (!/export const dynamicParams\s*=\s*false/.test(source)) return null;
    const lists = [
      ...source.matchAll(new RegExp(`\\{\\s*${param}:\\s*\\[([^\\]]*)\\]\\s*\\}`, 'g')),
    ].map((m) => [...m[1].matchAll(/'([^']*)'|"([^"]*)"/g)].map((v) => v[1] ?? v[2]));
    return lists.length ? lists.map((l) => l.join('/')) : null;
  }
  return null;
}

// The page.md that serves /docs/<path>, following the App Router: literal
// directories, then a dynamic folder whose static params list the rest. A
// .md URL is the copy scripts/gen-md-docs.ts writes: the page's path with
// [[...x]] folders left out, so it never carries a tab segment.
// Returns { page } or { error }.
export function resolvePage(docsDir, path) {
  const markdown = path.endsWith('.md');
  const segments = path
    .replace(/\.md$/, '')
    .split('/')
    .filter(Boolean);
  let dir = docsDir;
  let i = 0;
  for (; i < segments.length; i++) {
    const next = join(dir, segments[i]);
    if (segments[i].startsWith('[') || !isDir(next)) break;
    dir = next;
  }
  if (existsSync(join(dir, 'page.md')) && i === segments.length) {
    return { page: join(dir, 'page.md') };
  }
  const dynamic = dynamicDir(dir);
  const page = dynamic && join(dir, dynamic, 'page.md');
  if (!page || !existsSync(page)) return { error: `no page under ${DOCS_DIR} serves this path` };
  if (markdown) {
    return dynamic.startsWith('[[...') && i === segments.length
      ? { page }
      : { error: 'gen-md-docs.ts writes no Markdown copy for this path' };
  }
  const allowed = staticParams(dir, dynamic);
  if (!allowed) {
    return {
      error: `${DOCS_DIR}${dir.slice(docsDir.length)}/${dynamic} has no static list of paths (dynamicParams = false and generateStaticParams with literal values); the checker cannot tell whether this path exists`,
    };
  }
  const rest = segments.slice(i).join('/');
  return allowed.includes(rest)
    ? { page }
    : { error: `${dynamic} serves only: ${allowed.map((a) => a || '(none)').join(', ')}` };
}

// Every emitted docs link as { file, line, url }.
export function findLinks(root) {
  let out = '';
  try {
    out = execFileSync(
      'git',
      ['grep', '-n', '-o', '-E', URL_PATTERN, '--', ...PATHSPECS],
      { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
    );
  } catch (e) {
    if (e.status !== 1) throw e;
  }
  return out
    .split('\n')
    .filter(Boolean)
    .map((row) => {
      const [, file, line, url] = row.match(/^(.*?):(\d+):(.*)$/);
      return { file, line: Number(line), url: url.replace(/[.)]+$/, '') };
    });
}

export function checkDocsLinks(root) {
  const docsDir = join(root, DOCS_DIR);
  const links = findLinks(root);
  const pages = new Map();
  const problems = [];
  const urls = new Set();
  const anchors = new Set();

  for (const { file, line, url } of links) {
    urls.add(url);
    const [base, anchor] = url.split('#');
    const path = base.replace(/^https:\/\/sidekickdb\.co\/docs/, '');
    const { page, error } = resolvePage(docsDir, path);
    const where = `${file}:${line}: ${url}`;
    if (!page) {
      problems.push(`${where}: ${error}`);
      continue;
    }
    if (!anchor) continue;
    anchors.add(url);
    if (!pages.has(page)) {
      const result = headingIds(readFileSync(page, 'utf8'));
      for (const p of result.problems) problems.push(`${page}: ${p}`);
      pages.set(page, result.ids);
    }
    if (!pages.get(page).has(anchor)) {
      const rel = page.slice(root.length + 1);
      problems.push(`${where}: no heading in ${rel} has the id "${anchor}"`);
    }
  }
  return { links: links.length, urls: urls.size, anchors: anchors.size, problems };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--root');
  const root = resolve(
    i === -1
      ? execFileSync('git', ['rev-parse', '--show-toplevel'], {
          encoding: 'utf8',
        }).trim()
      : process.argv[i + 1],
  );
  const { links, urls, anchors, problems } = checkDocsLinks(root);
  for (const p of problems) console.log(p);
  console.log(
    `docs links: ${links} links, ${urls} distinct URLs, ${anchors} with an anchor; ${problems.length} problem(s)`,
  );
  process.exit(problems.length ? 1 : 0);
}
