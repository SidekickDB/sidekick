/**
 * Script for generating LLM rule files.
 *
 * Reads sidekick-rules.md and writes it to the docs site, the
 * create-sidekick-app template and the MCP server.
 *
 * Usage: pnpm exec tsx scripts/gen-llm-rules.ts
 */

import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const TEMPLATE_PATH = path.join(__dirname, '../lib/intern/sidekick-rules.md');
const TARGETS = [
  path.join(__dirname, '../public/llm-rules/AGENTS.md'),
  path.join(
    __dirname,
    '../../packages/create-sidekick-app/template/rules/AGENTS.md',
  ),
  // SidekickDB: the MCP server's learn tool returns this copy.
  path.join(__dirname, '../../packages/mcp/rules/AGENTS.md'),
];

function generateLLMRuleFiles() {
  console.log('Reading base rules file...');

  if (!fs.existsSync(TEMPLATE_PATH)) {
    throw new Error(`Template file not found: ${TEMPLATE_PATH}`);
  }

  const content = fs.readFileSync(TEMPLATE_PATH, 'utf-8');
  if (!content.trim()) {
    throw new Error('Template file is empty');
  }

  console.log('Generating LLM rule files...');
  for (const target of TARGETS) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
    console.log(`  ✅ Generated: ${target}`);
  }

  console.log('Successfully generated all LLM rule files');
}

try {
  console.log('Starting LLM rules generator...');
  generateLLMRuleFiles();
} catch (error) {
  console.error('Failed to generate LLM rule files:', error);
  process.exit(1);
}
