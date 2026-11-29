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

const sidekickConfigContents = (apiURI: string, dashURI?: string) => {
  const entries = [
    `  apiURI: ${JSON.stringify(apiURI)},`,
    dashURI ? `  dashURI: ${JSON.stringify(dashURI)},` : null,
  ]
    .filter(Boolean)
    .join('\n');

  return `export default {\n${entries}\n};\n`;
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

  const config = [
    apiURI ? `  apiURI: ${JSON.stringify(apiURI)},` : null,
    websocketURI ? `  websocketURI: ${JSON.stringify(websocketURI)},` : null,
    dashURI
      ? `  devtool: {\n    dashURI: ${JSON.stringify(dashURI)},\n  },`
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
    sidekickConfigContents(normalizedAPIURI, dashURI),
  );
};
