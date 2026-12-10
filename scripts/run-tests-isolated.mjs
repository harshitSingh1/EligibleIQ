#!/usr/bin/env node
/**
 * EligibleIQ — Sequential Isolated Bun Test Runner
 *
 * Runs each test file in its own isolated child `bun test <file>` process with
 * `NODE_ENV=test` so that embedded PGlite WebAssembly linear memory heaps are
 * completely reclaimed by the OS kernel between suites, preventing OOM crashes
 * in 4 GB containers or CI workers without removing tests or weakening assertions.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = process.cwd();
const SEARCH_DIRS = ['lib', 'tests'];

function discoverTestFiles(dirPath) {
  const results = [];
  if (!fs.existsSync(dirPath)) return results;

  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.next') continue;
      results.push(...discoverTestFiles(fullPath));
    } else if (
      entry.isFile() &&
      (entry.name.endsWith('.test.ts') || entry.name.endsWith('.test.tsx'))
    ) {
      results.push(path.relative(ROOT_DIR, fullPath));
    }
  }
  return results;
}

const cliArgs = process.argv.slice(2);
let targetFiles = [];

if (cliArgs.length > 0) {
  for (const arg of cliArgs) {
    const resolved = path.resolve(ROOT_DIR, arg);
    if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
      targetFiles.push(...discoverTestFiles(resolved));
    } else {
      targetFiles.push(arg);
    }
  }
} else {
  for (const dir of SEARCH_DIRS) {
    targetFiles.push(...discoverTestFiles(path.join(ROOT_DIR, dir)));
  }
}

targetFiles = Array.from(new Set(targetFiles)).sort();

if (targetFiles.length === 0) {
  console.error('No test files matched.');
  process.exit(1);
}

console.log(
  `Running ${targetFiles.length} test file(s) sequentially in isolated Bun processes (NODE_ENV=test)...`
);

let passedFiles = 0;
const failedFiles = [];
const startTimeMs = Date.now();

for (let i = 0; i < targetFiles.length; i += 1) {
  const file = targetFiles[i];
  const fileStartMs = Date.now();
  process.stdout.write(
    `\n[${i + 1}/${targetFiles.length}] bun test ${file}\n`
  );

  const result = spawnSync('bun', ['test', file], {
    cwd: ROOT_DIR,
    stdio: 'inherit',
    env: {
      ...process.env,
      NODE_ENV: 'test',
    },
  });

  const elapsedMs = Date.now() - fileStartMs;
  if (result.status === 0) {
    passedFiles += 1;
  } else {
    failedFiles.push({
      file,
      status: result.status,
      signal: result.signal,
      elapsedMs,
    });
  }
}

const totalElapsedSec = ((Date.now() - startTimeMs) / 1000).toFixed(2);
console.log(
  `\n================================================================================`
);
console.log(
  `Isolated Test Summary: ${passedFiles}/${targetFiles.length} files passed in ${totalElapsedSec}s.`
);

if (failedFiles.length > 0) {
  console.error(`Failed test files (${failedFiles.length}):`);
  for (const failure of failedFiles) {
    console.error(
      `  - ${failure.file} (exit=${failure.status ?? 'null'}, signal=${failure.signal ?? 'none'})`
    );
  }
  process.exit(1);
}
