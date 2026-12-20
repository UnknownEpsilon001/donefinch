import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { render } from '../src/report.js';

test('orders statuses, bounds reasons and escapes terminal control characters', () => {
  const report = render(['PASSED', 'FAILED', 'UNTESTED', 'UNKNOWN', 'STALE'].map(status => ({
    task: { id: 'a', title: 'Fake\nstatus\x1b' },
    status, reasons: ['first', 'second', 'third', 'fourth', 'fifth'],
  })));
  assert.deepEqual(report.match(/^[A-Z]{4,}/gm), ['FAILED', 'UNKNOWN', 'STALE', 'UNTESTED', 'PASSED']);
  assert.match(report, /\+2 more/);
  assert.doesNotMatch(report, /fourth|\x1b|Fake\n/);
});

test('resume and hook preserve state and never replay checks', async t => {
  const root = await mkdtemp(join(tmpdir(), 'donefinch-resume-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const bin = fileURLToPath(new URL('../bin/donefinch.js', import.meta.url));
  function cli(...args) {
    const child = spawnSync(process.execPath, [bin, ...args], {
      cwd: root, encoding: 'utf8', timeout: 15000, input: '{}',
    });
    assert.equal(child.status, 0, child.stderr || String(child.error));
    return child.stdout;
  }
  cli('init');
  assert.match(cli('resume'), /donefinch set/);
  await writeFile(join(root, 'source'), 'before');
  cli('set', 'build', 'Check source', '--watch', 'source');
  cli('check', 'build', '--', process.execPath, '-e', "require('node:fs').appendFileSync('count','1')");
  const file = join(root, '.donefinch', 'state.json');
  const original = await readFile(file, 'utf8');
  assert.match(cli('resume'), /PASSED +build/);
  await writeFile(join(root, 'source'), 'after');
  const report = cli('resume');
  assert.match(report, /STALE +build/);
  assert.match(report, /Changed: source/);
  assert.equal(cli('resume'), report);
  assert.match(JSON.stringify(JSON.parse(cli('resume', '--hook'))), /STALE +build/);
  assert.equal(await readFile(file, 'utf8'), original);
  assert.equal(await readFile(join(root, 'count'), 'utf8'), '1');
});
