import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, readFile, writeFile, link, mkdir, symlink, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { init, withWriter } from '../src/store.js';
import { readHandoff, saveHandoff, clearHandoff } from '../src/handoff.js';

const input = { goal: 'Fix checkout', next: 'Review fixture' };

async function fixture(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'donefinch handoff ')));
  t.after(() => rm(root, { recursive: true, force: true }));
  await init(root);
  const file = join(root, '.donefinch', 'handoff.json');
  return { root, file, state: join(root, '.donefinch', 'state.json') };
}

test('handoff updates and clear preserve checks and guard stale writers', async t => {
  const {root, file, state} = await fixture(t);
  const before = await readFile(state);
  assert.deepEqual(await readHandoff(root), {revision: 0, handoff: null, warnings: []});
  const first = await saveHandoff(root, input);
  assert.equal(first.revision, 1);
  assert.deepEqual(await readHandoff(root), first);
  await assert.rejects(saveHandoff(root, input), /revision/i);
  await assert.rejects(clearHandoff(root, 0), /revision/i);
  await withWriter(root, () => assert.rejects(clearHandoff(root, 1), /busy/));
  const updates = await Promise.allSettled([1, 2].map(() => saveHandoff(root, {...input, revision: 1})));
  assert.equal(updates.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal((await clearHandoff(root, 2)).revision, 3);
  assert.equal((await readHandoff(root)).handoff, null);
  assert.doesNotMatch(await readFile(file, 'utf8'), /checkout/);
  await assert.rejects(saveHandoff(root, {...input, revision: 1}), /revision/i);
  await saveHandoff(root, {goal: 'New goal', status: 'complete', revision: 3});
  assert.deepEqual(await readFile(state), before);
});

test('invalid input and interrupted writes leave the previous record untouched', async t => {
  const {root, file} = await fixture(t);
  await saveHandoff(root, input);
  const before = await readFile(file);
  await writeFile(file + '.tmp', '{');
  const many = Array(5).fill('🌍'.repeat(300));
  for (const patch of [
    {goal: ''}, {next: ''}, {goal: 'x'.repeat(301)}, {next: 'bad\nline'}, {goal: 'passWord=secret'},
    {goal: 'Authorization: Bearer abcdefghijklmnop'}, {next: 'sk-' + 'X'.repeat(40)},
    {next: 'Edit C:\\Users\\person\\file.txt'}, {done: ['Read /home/person/project']},
    {next: 'Read ../outside.txt'}, {next: 'API_TOKEN="hidden"'},
    {status: 'complete'}, {status: 'done'}, {done: Array(6).fill('x')}, {checkIds: ['unknown']},
    {files: ['../outside']}, {files: [file]}, {done: many, decisions: many, blockers: many},
    {savedAt: 'bad'}, {transcript: 'raw conversation'},
  ]) await assert.rejects(saveHandoff(root, {...input, revision: 1, ...patch}), {exitCode: 2});
  assert.deepEqual(await readFile(file), before);
  assert.equal((await readHandoff(root)).revision, 1);
  for (const data of ['{', ' '.repeat(16385), JSON.stringify({...JSON.parse(before), extra: true})]) {
    await writeFile(file, data);
    await assert.rejects(readHandoff(root), {exitCode: 3});
    await assert.rejects(saveHandoff(root, input), {exitCode: 3});
  }
});

test('reject linked records and watched directory junctions', async t => {
  const {root, file, state} = await fixture(t);
  await mkdir(join(root, 'dir'));
  await symlink(join(root, 'dir'), join(root, 'alias'), 'junction');
  await assert.rejects(saveHandoff(root, {...input, files: ['alias/example']}));
  await link(state, file);
  await assert.rejects(readHandoff(root), {exitCode: 3});
  await assert.rejects(saveHandoff(root, input), {exitCode: 3});
});

test('handoff warns on change and removal without storing file contents', async t => {
  const {root, file} = await fixture(t);
  const source = join(root, 'sample.txt');
  await writeFile(source, 'secret canary');
  await saveHandoff(root, {...input, files: ['sample.txt']});
  assert.doesNotMatch(await readFile(file, 'utf8'), /canary/);
  await writeFile(source, 'different');
  assert.match((await readHandoff(root)).warnings.join(), /Changed: sample.txt/);
  await rm(source);
  assert.ok((await readHandoff(root)).warnings.length);
});

test('Git branch drift is distinct from ordinary file drift', async t => {
  const {root} = await fixture(t);
  const git = (...args) => execFileSync('git', args, {cwd: root, stdio: 'pipe'});
  git('init', '-b', 'main');
  await writeFile(join(root, 'old.txt'), 'original');
  await saveHandoff(root, {...input, files: ['old.txt']});
  git('symbolic-ref', 'HEAD', 'refs/heads/other');
  await rm(join(root, 'old.txt'));
  assert.match((await readHandoff(root)).warnings.join(), /branch changed/i);
});
