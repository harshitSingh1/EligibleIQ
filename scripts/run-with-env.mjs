#!/usr/bin/env node
/**
 * EligibleIQ — Cross-Platform Command & Environment Runner
 *
 * Replaces Unix-only `VAR=val cmd` inline prefixes in package.json scripts so
 * `dev`, `build`, `start`, `lint`, and `typecheck` run identically on Windows
 * PowerShell / cmd.exe, Linux, macOS, Bun, GitHub Actions, and Vercel.
 */

import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export function parseRunWithEnvArgs(argv) {
  const separatorIndex = argv.indexOf('--');
  if (separatorIndex === -1) {
    throw new Error('run-with-env: expected "--" separator before target command.');
  }

  const flagArgs = argv.slice(0, separatorIndex);
  const commandParts = argv.slice(separatorIndex + 1);
  if (commandParts.length === 0) {
    throw new Error('run-with-env: missing target command after "--".');
  }

  const defaults = {};
  const overrides = {};
  let defaultHeapMb = null;
  let devHeapDefaultMb = null;

  for (let i = 0; i < flagArgs.length; i += 1) {
    const flag = flagArgs[i];
    if (flag === '--default' || flag === '--set') {
      const assignment = flagArgs[i + 1];
      if (!assignment || !assignment.includes('=')) {
        throw new Error(`run-with-env: invalid ${flag} assignment "${assignment ?? ''}".`);
      }
      const eqIdx = assignment.indexOf('=');
      const key = assignment.slice(0, eqIdx).trim();
      const val = assignment.slice(eqIdx + 1);
      if (!key) {
        throw new Error(`run-with-env: empty environment variable name in ${flag}.`);
      }
      if (flag === '--default') {
        defaults[key] = val;
      } else {
        overrides[key] = val;
      }
      i += 1;
    } else if (flag === '--heap-mb' || flag === '--dev-heap-mb') {
      const rawMb = flagArgs[i + 1];
      const parsed = Number.parseInt(rawMb ?? '', 10);
      if (!Number.isFinite(parsed) || parsed < 256 || parsed > 32768) {
        throw new Error(`run-with-env: invalid heap MB value "${rawMb ?? ''}" for ${flag}.`);
      }
      if (flag === '--dev-heap-mb') {
        devHeapDefaultMb = parsed;
      } else {
        defaultHeapMb = parsed;
      }
      i += 1;
    } else {
      throw new Error(`run-with-env: unrecognized option "${flag}".`);
    }
  }

  return {
    defaults,
    overrides,
    defaultHeapMb,
    devHeapDefaultMb,
    command: commandParts[0],
    commandArgs: commandParts.slice(1),
  };
}

export function resolveCommandArgs(args, tmpDir = os.tmpdir()) {
  return args.map((arg) =>
    arg.replace(/\{TMPDIR:([^}]+)\}/g, (_match, fileName) => path.join(tmpDir, fileName))
  );
}

export function buildChildEnvironment(parsed, baseEnv = process.env, cwd = process.cwd()) {
  const nextEnv = { ...baseEnv };

  for (const [key, value] of Object.entries(parsed.defaults)) {
    if (!nextEnv[key] || String(nextEnv[key]).trim() === '') {
      nextEnv[key] = value;
    }
  }

  for (const [key, value] of Object.entries(parsed.overrides)) {
    nextEnv[key] = value;
  }

  let effectiveHeapMb = parsed.defaultHeapMb;
  if (parsed.devHeapDefaultMb !== null) {
    const customDevHeap = Number.parseInt(String(nextEnv.ELIGIBLEIQ_DEV_HEAP_MB ?? ''), 10);
    effectiveHeapMb =
      Number.isFinite(customDevHeap) && customDevHeap >= 256 && customDevHeap <= 32768
        ? customDevHeap
        : parsed.devHeapDefaultMb;
  }

  if (effectiveHeapMb !== null) {
    const existingNodeOptions = String(nextEnv.NODE_OPTIONS ?? '').trim();
    if (!/--max-old-space-size(?:=|\s+)/i.test(existingNodeOptions)) {
      nextEnv.NODE_OPTIONS = existingNodeOptions
        ? `${existingNodeOptions} --max-old-space-size=${effectiveHeapMb}`
        : `--max-old-space-size=${effectiveHeapMb}`;
    }
  }

  const binDir = path.join(cwd, 'node_modules', '.bin');
  const existingPath = nextEnv.PATH ?? nextEnv.Path ?? '';
  const pathKey = Object.keys(nextEnv).find((k) => k.toLowerCase() === 'path') || 'PATH';
  nextEnv[pathKey] = existingPath ? `${binDir}${path.delimiter}${existingPath}` : binDir;

  return nextEnv;
}

export function runWithEnv(argv, options = {}) {
  const cwd = options.cwd ?? process.cwd();
  const baseEnv = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const parsed = parseRunWithEnvArgs(argv);
  const childEnv = buildChildEnvironment(parsed, baseEnv, cwd);
  const resolvedArgs = resolveCommandArgs(parsed.commandArgs, options.tmpDir);

  const result = spawnSync(parsed.command, resolvedArgs, {
    cwd,
    env: childEnv,
    stdio: 'inherit',
    shell: true,
  });

  if (result.error) {
    throw result.error;
  }
  return result.status ?? 1;
}

const isEntrypoint =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint) {
  try {
    const exitCode = runWithEnv(process.argv.slice(2));
    process.exit(exitCode);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
