#!/usr/bin/env node
import { realpath } from 'node:fs/promises';
import pkg from '../package.json' with { type: 'json' };
import { parse } from '../src/args.js';
import { clean, help } from '../src/report.js';
import { dispatch } from '../src/commands.js';

try {
  const op = parse(process.argv.slice(2));
  if (op.command === 'help') console.log(help);
  else if (op.command === 'version') console.log(pkg.version);
  else {
    if (op.hook && !process.stdin.isTTY) process.stdin.resume();
    process.exitCode = await dispatch(op, { root: await realpath(process.cwd()) });
  }
} catch (error) {
  const code = error.exitCode === 2 ? 2 : 3;
  const message = error.exitCode ? error.message : 'Operation failed. Check project permissions and paths.';
  console.error('Donefinch: ' + clean(message));
  process.exitCode = code;
}
