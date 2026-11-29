import fs from 'fs-extra';
import path from 'path';
import { projectBaseConfig, type ProjectBase } from './projectBase.js';

export const applyEnvFile = (
  base: ProjectBase,
  projectDir: string,
  appId: string,
  adminToken: string,
) => {
  const envPath = path.join(projectDir, '.env');
  const envVarName = projectBaseConfig[base].appIdEnvName;
  const envContent = `${envVarName}=${appId}\nSIDEKICK_APP_ADMIN_TOKEN=${adminToken}`;

  // SidekickDB: appended, applyBackendConfig may have written the server URL.
  fs.appendFileSync(envPath, envContent);
};
