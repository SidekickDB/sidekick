#!/usr/bin/env node
import { runCli } from './cli.js';
import path from 'path';
import fs from 'fs-extra';
import { type PackageJson } from 'type-fest';
import { log, outro } from '@clack/prompts';
import { renderTitle } from './utils/title.js';
import { scaffoldBase } from './scaffold.js';
import { runInstallCommand } from './installPackages.js';
import { getUserPkgManager } from './utils/getUserPkgManager.js';
import chalk from 'chalk';
import { addRuleFiles } from './ruleFiles.js';
import { initializeGit } from './git.js';
import { tryConnectApp } from './login.js';
import { applyEnvFile } from './env.js';
import { detectTerminalTheme } from './terminalTheme.js';
import {
  getCodeColors,
  SHOW_CURSOR,
  wrappedWindowOutput,
} from './utils/logger.js';
import { promptClaude } from './claude.js';
import { parseNameAndPath } from './utils/validateAppName.js';
import { execa } from 'execa';
import { getRules, getSchema } from './utils/appConfig.js';
import { printAppCreateResult } from './utils/printAppCreateResult.js';
import { applyBackendConfig } from './backendConfig.js';
import { setPackageManagerField } from './packageManagerField.js';
import {
  sidekickBackendOrigin,
  sidekickDashOrigin,
  missingBackendOriginMessage,
} from './utils/fetch.js';

const main = async () => {
  if (
    !process.argv.some((arg) =>
      ['-h', '--help', '--version', '-V'].includes(arg),
    )
  ) {
    renderTitle();

    // Fail before asking any questions: there is no default server.
    if (!sidekickBackendOrigin) {
      console.error(chalk.red(missingBackendOriginMessage));
      process.exit(1);
    }
  }

  const theme = await detectTerminalTheme();
  const project = await runCli();

  const [scopedAppName, appDir] = parseNameAndPath(project.appName);

  const pkgManager = getUserPkgManager(project.base);

  const projectDir = await scaffoldBase(project, appDir);

  if (sidekickBackendOrigin) {
    applyBackendConfig(
      project.base,
      projectDir,
      sidekickBackendOrigin,
      sidekickDashOrigin ?? undefined,
    );
  }

  addRuleFiles({
    projectDir,
    ruleFilesToAdd: project.ruleFiles,
  });

  const scaffoldMetadata = {
    template: project.base,
    aiTool: project.ruleFiles ?? 'none',
    usedAiPrompt: !!project.prompt,
    rules: getRules(projectDir),
    schema: getSchema(projectDir),
  };

  const possibleAppTokenPair = await tryConnectApp(
    // project-name -> Project Name
    // . -> Folder Name
    // @org/scoped -> Scoped
    appDir === '.' ? scopedAppName : appDir,
    project,
    scaffoldMetadata,
  );
  printAppCreateResult(possibleAppTokenPair);
  if (possibleAppTokenPair) {
    applyEnvFile(
      project.base,
      projectDir,
      possibleAppTokenPair.appId,
      possibleAppTokenPair.adminToken,
    );
  }

  // Update package.json with app name
  const pkgJson = fs.readJSONSync(
    path.join(projectDir, 'package.json'),
  ) as PackageJson;
  pkgJson.name = scopedAppName;
  // SidekickDB: see packageManagerField.ts.
  await setPackageManagerField(
    pkgJson,
    pkgManager,
    process.env.npm_config_user_agent,
    async () => {
      const { stdout } = await execa(pkgManager, ['-v'], {
        cwd: projectDir,
      });
      return stdout.trim();
    },
  );

  fs.writeJSONSync(path.join(projectDir, 'package.json'), pkgJson, {
    spaces: 2,
  });

  await runInstallCommand(pkgManager, projectDir);

  if (project.createRepo) {
    await initializeGit(projectDir);
  }

  if (project.prompt) {
    await promptClaude(project.prompt, projectDir);
    process.stdout.write(SHOW_CURSOR);
  }

  outro(`Done!`);

  const startScript = project.base === 'expo' ? 'start' : 'dev';

  if (possibleAppTokenPair) {
    // already linked
    console.log(`
  🎉 Success! Your project is ready to go!

  To get started:
    1. ${getCodeColors(theme, 'cd ' + appDir)}
    2. ${getCodeColors(theme, pkgManager + ` run ` + startScript)}
  `);
    if (possibleAppTokenPair.approach === 'ephemeral') {
      console.log(`
  An ephemeral app has been created and added to your .env file.
  It will expire in two weeks. For a permanent app, sign in and use ${getCodeColors(theme, 'npx @sidekickdb/cli claim')}
`);
    }
  } else {
    console.log(`
  🎉 Success! Your project is ready to go!

  To get started:
    1. ${getCodeColors(theme, 'cd ' + appDir)}
    2. Create a new app on ${chalk.underline(sidekickDashOrigin ?? 'your SidekickDB dashboard')}
    3. Add your APP_ID to the .env file
    4. ${getCodeColors(theme, pkgManager + ` run ` + startScript)}
  `);
  }

  // SidekickDB: what the AI SDK starter needs besides the app.
  if (project.base === 'vercel-ai-sdk') {
    console.log(`  Before you chat, set OPENAI_API_KEY (or ANTHROPIC_API_KEY with a claude-… AI_MODEL) in .env.
  The preview creates a temporary app for each chat. Temporary apps are off by default on self-hosted servers; operators can enable them in Deployment Settings.
`);
  }

  process.stdout.write(SHOW_CURSOR);
  process.exit(0);
};

main().catch((err) => {
  log.error('Aborting installation...');
  wrappedWindowOutput(err.message, log.error);
  process.stdout.write(SHOW_CURSOR);
  process.exit(1);
});

// On ctrl-c, show cursor again
process.on('SIGINT', () => {
  process.stdout.write(SHOW_CURSOR);
  process.exit(0);
});
