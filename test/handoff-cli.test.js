import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parse } from '../src/args.js';
import { renderBrief } from '../src/report.js';

const bin = fileURLToPath(new URL('../bin/donefinch.js', import.meta.url));

async function project(t) {
  const root = await mkdtemp(join(tmpdir(), 'donefinch-handoff-cli-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  function cli(args, input = '', code = 0) {
    const result = spawnSync(process.execPath, [bin, ...args], {
      cwd: root, encoding: 'utf8', timeout: 15000, input,
    });
    assert.equal(result.status, code, result.stderr || String(result.error));
    return result.stdout;
  }
  cli(['init']);
  return { root, cli };
}

test('handoff flags and revisions are unambiguous', () => {
  for (const flags of [
    [], ['show', 'extra'], ['clear'], ['clear', '--revision', '-1'],
    ['save', '--goal', 'one', '--goal', 'two'], ['save', '--file'],
    ['save', '--revision', '1e3'], ['save', '--unknown', 'x'],
  ]) assert.throws(() => parse(['handoff', ...flags]), { exitCode: 2 });
});

test('large startup reports preserve blockers, drift and urgent checks within budget', () => {
  const long = '🌑'.repeat(300);
  const saved = { revision: 7, warnings: ['Branch changed', 'Changed: ' + long], handoff: {
    goal: long, status: 'active', savedAt: new Date().toISOString(), next: 'Test limits',
    blockers: Array.from({ length: 5 }, (_, i) => i + long.slice(2)),
    done: [long], decisions: [long], files: [], checkIds: [],
  } };
  const report = renderBrief(saved, [
    {status:'FAILED',task:{id:'expiry'},reasons:[]}, {status:'STALE',task:{id:'cards'},reasons:[]},
  ]);
  assert.ok(report.length <= 1600);
  assert.ok(report.isWellFormed());
  assert.match(report, /Test limits/);
  assert.match(report, /Blocker: 4/);
  assert.match(report, /Branch changed/);
  assert.match(report, /FAILED +expiry/);
  assert.match(report, /STALE +cards/);
  assert.match(report, /truncated/);
});

test('named flags, JSON updates, startup report and clear preserve check evidence', async t => {
  const { root, cli } = await project(t);
  await writeFile(join(root, 'cards'), 'original');
  cli(['set', 'pay', 'Reject expired cards', '--watch', 'cards']);
  cli(['check', 'pay', '--', process.execPath, '--version']);
  assert.match(cli(['handoff', 'show']), /revision 0/);
  assert.match(cli(['handoff', 'save', '--revision', '0', '--goal', 'Validate expiry',
    '--status', 'active', '--next', 'Test month end', '--file', 'cards', '--check', 'pay',
    '--done', 'Changed logic', '--done', 'Added fixture', '--decision', 'Use UTC']), /revision 1/);
  const hook = () => JSON.parse(cli(['resume', '--hook'], '{}')).hookSpecificOutput.additionalContext;
  const context = hook();
  for (const text of ['Validate expiry', 'Test month end', 'Use UTC', 'Changed logic', 'Added fixture']) {
    assert.ok(context.includes(text));
  }
  await writeFile(join(root, 'cards'), 'changed');
  const list = Array.from({ length: 5 }, (_, i) => i + 'a'.repeat(290));
  cli(['handoff', 'save'], JSON.stringify({
    revision: 1, goal: 'Finish validation', status: 'active', next: 'Review expiry date',
    blockers: ['Device unavailable'], done: list, decisions: list.map(s => s + 'd'),
    files: ['cards'],
  }));
  const report = hook();
  assert.match(report, /STALE +pay/);
  assert.match(report, /Review expiry date/);
  assert.match(report, /Device unavailable/);
  assert.match(cli(['handoff', 'show']), /revision 2/);
  cli(['handoff', 'clear', '--revision', '2']);
  assert.match(cli(['handoff', 'show']), /revision 3/);
  assert.doesNotMatch(hook(), /Review expiry date/);
  assert.match(cli(['resume']), /STALE +pay/);
});

test('reject malformed input and recover checks when handoff is unreadable', async t => {
  const { root, cli } = await project(t);
  cli(['handoff', 'save'], '{invalid', 2);
  cli(['handoff', 'save'], ' '.repeat(16385), 2);
  cli(['set', 'mobile', 'Review layout']);
  await writeFile(join(root, '.donefinch', 'handoff.json'), '{malformed');
  const report = cli(['resume']);
  assert.match(report, /Handoff unavailable/);
  assert.match(report, /UNTESTED +mobile/);
});
