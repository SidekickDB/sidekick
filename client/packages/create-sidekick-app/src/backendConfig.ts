import fs from 'fs-extra';
import path from 'path';
import {
  projectBaseConfig,
  type BackendConfigFile,
  type ProjectBase,
} from './projectBase.js';

const normalizeAPIURI = (apiURI: string) => apiURI.replace(/\/+$/, '');

// SidekickDB: a starter file that reads its server URL from an environment
// variable keeps reading it, so the whole starter (vercel-ai-sdk's preview
// too) uses one value; applyBackendConfig writes the variable to .env.
const apiURIEnvName = (contents: string) =>
  contents.match(/apiURI: process\.env\.(\w+)/)?.[1];

// SidekickDB: written lines use the quote style of the starter's own file, so
// a starter whose Prettier config has `singleQuote` still passes its check.
type Quote = "'" | '"';

const quoteStyle = (contents: string): Quote =>
  contents.match(/^import [^;]*? from (['"])/m)?.[1] === "'" ? "'" : '"';

const stringLiteral = (value: string, quote: Quote) =>
  quote === '"'
    ? JSON.stringify(value)
    : `'${JSON.stringify(value).slice(1, -1).replace(/\\"/g, '"').replace(/'/g, "\\'")}'`;

// SidekickDB: a named default export, which `import/no-anonymous-default-export`
// (in eslint-config-next) accepts.
const sidekickConfigContents = (
  apiURI: string,
  quote: Quote,
  dashURI?: string,
) => {
  const entries = [
    `  apiURI: ${stringLiteral(apiURI, quote)},`,
    dashURI ? `  dashURI: ${stringLiteral(dashURI, quote)},` : null,
  ]
    .filter(Boolean)
    .join('\n');

  return `const config = {\n${entries}\n};\n\nexport default config;\n`;
};

export const websocketURIFromAPIURI = (apiURI: string) => {
  let websocketURI: URL;
  try {
    websocketURI = new URL(normalizeAPIURI(apiURI));
  } catch {
    throw new Error('SIDEKICK_CLI_API_URI must be a valid HTTP(S) URL');
  }

  if (websocketURI.protocol === 'http:') {
    websocketURI.protocol = 'ws:';
  } else if (websocketURI.protocol === 'https:') {
    websocketURI.protocol = 'wss:';
  } else {
    throw new Error('SIDEKICK_CLI_API_URI must be a valid HTTP(S) URL');
  }

  websocketURI.pathname = `${websocketURI.pathname.replace(/\/+$/, '')}/runtime/session`;
  websocketURI.search = '';
  websocketURI.hash = '';

  return websocketURI.toString();
};

const injectInitConfig = ({
  contents,
  initializer,
  apiURI,
  websocketURI,
  dashURI,
}: {
  contents: string;
  initializer: string;
  apiURI?: string;
  websocketURI?: string;
  dashURI?: string;
}) => {
  const initStart = `${initializer}({`;
  if (!contents.includes(initStart)) {
    throw new Error(`Could not find ${initStart} in scaffolded database file`);
  }

  const quote = quoteStyle(contents);
  const config = [
    apiURI ? `  apiURI: ${stringLiteral(apiURI, quote)},` : null,
    websocketURI
      ? `  websocketURI: ${stringLiteral(websocketURI, quote)},`
      : null,
    dashURI
      ? `  devtool: {\n    dashURI: ${stringLiteral(dashURI, quote)},\n  },`
      : null,
  ]
    .filter(Boolean)
    .join('\n');
  // SidekickDB: nothing to add to a file that reads its server URL from the
  // environment and gets no devtool config.
  if (!config) {
    return contents;
  }

  return contents.replace(initStart, `${initStart}\n${config}`);
};

const injectBackendConfig = (
  file: BackendConfigFile,
  contents: string,
  apiURI: string,
  websocketURI: string,
  dashURI?: string,
) => {
  // SidekickDB: see apiURIEnvName.
  const readsAPIURIFromEnv = apiURIEnvName(contents) !== undefined;
  return injectInitConfig({
    contents,
    initializer: file.initializer,
    apiURI: readsAPIURIFromEnv ? undefined : apiURI,
    websocketURI:
      file.websocket && !readsAPIURIFromEnv ? websocketURI : undefined,
    dashURI: file.injectDevtoolConfig ? dashURI : undefined,
  });
};

export const applyBackendConfig = (
  base: ProjectBase,
  projectDir: string,
  apiURI: string,
  dashURI?: string,
) => {
  const normalizedAPIURI = normalizeAPIURI(apiURI);
  const websocketURI = websocketURIFromAPIURI(normalizedAPIURI);

  const updates = projectBaseConfig[base].backendConfigFiles.map((file) => {
    const filePath = path.join(projectDir, file.path);
    const contents = fs.readFileSync(filePath, 'utf8');
    return {
      filePath,
      quote: quoteStyle(contents),
      envName: apiURIEnvName(contents),
      contents: injectBackendConfig(
        file,
        contents,
        normalizedAPIURI,
        websocketURI,
        dashURI,
      ),
    };
  });

  for (const update of updates) {
    fs.writeFileSync(update.filePath, update.contents);
  }

  const envNames = new Set(updates.flatMap((u) => u.envName ?? []));
  for (const envName of envNames) {
    fs.appendFileSync(
      path.join(projectDir, '.env'),
      `${envName}=${normalizedAPIURI}\n`,
    );
  }

  fs.writeFileSync(
    path.join(projectDir, 'sidekick.config.ts'),
    sidekickConfigContents(normalizedAPIURI, updates[0]?.quote ?? '"', dashURI),
  );
};
