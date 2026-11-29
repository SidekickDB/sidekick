import { createHash } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import envPaths from 'env-paths';

function normalizeApiURI(apiURI: string) {
  const url = new URL(apiURI);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('SidekickDB API URI must use http:// or https://');
  }

  url.search = '';
  url.hash = '';
  url.pathname = url.pathname.replace(/\/+$/, '');

  return url.toString().replace(/\/$/, '');
}

function getAuthConfigFilePath(apiURI: string) {
  const normalizedApiURI = normalizeApiURI(apiURI);
  const backendKey = createHash('sha256')
    .update(normalizedApiURI)
    .digest('hex');
  const { config: configDir } = envPaths('sidekick');

  return join(configDir, 'auth', backendKey);
}

async function readFileOrNull(filePath: string) {
  try {
    return (await readFile(filePath, 'utf8')).trim();
  } catch (error) {
    if (isFileNotFoundError(error)) {
      return null;
    }
    throw error;
  }
}

// SidekickDB: tokens are stored per backend only; there is no older
// location to read.
export async function readAuthToken(apiURI: string) {
  return (await readFileOrNull(getAuthConfigFilePath(apiURI))) || null;
}

export async function writeAuthToken(apiURI: string, authToken: string) {
  await writeAuthTokenFile(getAuthConfigFilePath(apiURI), authToken);
}

async function writeAuthTokenFile(filePath: string, authToken: string) {
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, authToken, { encoding: 'utf8', mode: 0o600 });
}

export async function removeAuthToken(apiURI: string) {
  return removeFileIfExists(getAuthConfigFilePath(apiURI));
}

async function removeFileIfExists(filePath: string) {
  try {
    await unlink(filePath);
    return true;
  } catch (error) {
    if (isFileNotFoundError(error)) {
      return false;
    }
    throw error;
  }
}

function isFileNotFoundError(error: unknown): error is NodeJS.ErrnoException {
  return (
    error instanceof Error &&
    'code' in error &&
    (error as NodeJS.ErrnoException).code === 'ENOENT'
  );
}
