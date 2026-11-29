import { expect, test } from 'vitest';
import { backupDownloadCommand } from './backupDownloadCommand';

test('the backup download command always names the server', () => {
  for (const apiURI of ['http://localhost:8888', 'https://db.example.com']) {
    expect(backupDownloadCommand(apiURI, 'b1', 'a1')).toBe(
      `SIDEKICK_CLI_API_URI='${apiURI}' npx @sidekickdb/cli@latest backup download b1 --app a1`,
    );
  }
});
