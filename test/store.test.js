import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, readdir, mkdir, symlink, unlink, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { init, read, save, withWriter } from '../src/store.js';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'donefinch state '));
  t.after(() => rm(root, {recursive: true, force: true}));
  const dir = join(root, '.donefinch');
  return { root, dir, state: join(dir, 'state.json'), ignore: join(dir, '.gitignore') };
}

const data = {schema: 1, tasks: [{ id: 'ui', title: 'Test', watch: [], last: null }]};

test('initialize once and preserve contents on repeat', async t => {
  const {root, state, ignore} = await fixture(t);
  await assert.rejects(read(root), {exitCode: 2});
  assert.equal(await init(root), true);
  assert.equal(await readFile(ignore, 'utf8'), '*\n');
  assert.deepEqual(await read(root), {schema: 1, tasks: []});
  await withWriter(root, () => save(root, data));
  const before = await readFile(state);
  assert.equal(await init(root), false);
  assert.deepEqual(await readFile(state), before);
  assert.deepEqual(await read(root), data);
});

test('lock prevents concurrent access and releases on failures', async t => {
  const {root, dir} = await fixture(t);
  await init(root);
  await assert.rejects(withWriter(root, async () => {
    await assert.rejects(read(root), {exitCode: 3});
    await assert.rejects(init(root), {exitCode: 3});
    await assert.rejects(withWriter(root, () => {}), {exitCode: 3});
    assert.equal((await read(root, {locked:true})).schema, 1);
    throw new Error('callback failure');
  }), /callback failure/);
  assert.equal(await withWriter(root, () => 42), 42);
  assert.deepEqual((await readdir(dir)).sort(), ['.gitignore', 'state.json']);
});

test('do not overwrite malformed, oversized, partial or unrelated state', async t => {
  const { root, dir, state, ignore } = await fixture(t);
  await mkdir(dir);
  await assert.rejects(init(root), {exitCode: 3});
  assert.deepEqual(await readdir(dir), []);
  await writeFile(ignore, '*\n');
  for (const content of ['{', '{"schema":2,"tasks":[]}', ' '.repeat(8388609)]) {
    await writeFile(state, content);
    await assert.rejects(read(root), {exitCode: 3});
    await assert.rejects(init(root), {exitCode: 3});
    assert.equal(await readFile(state, 'utf8'), content);
  }
  await writeFile(state, JSON.stringify(data));
  await writeFile(ignore, '# unsafe');
  await assert.rejects(init(root), {exitCode: 3});
});

test('failed final save leaves running marker', async t => {
  const {root} = await fixture(t);
  await init(root);
  const running = structuredClone(data);
  running.tasks[0].last = {kind: 'running', at: new Date().toISOString()};
  await withWriter(root, async () => {
    await save(root, running);
    await assert.rejects(save(root, {schema: 2, tasks: []}), {exitCode: 3});
  });
  assert.deepEqual(await read(root), running);
});

test('writer leaves a replacement lock alone if its directory was moved', async t => {
  const {root, dir} = await fixture(t);
  await init(root);
  const lock = join(dir, 'write.lock');
  await assert.rejects(withWriter(root, async () => {
    await rename(dir, join(root, 'previous'));
    await mkdir(dir);
    await writeFile(lock, 'other writer');
  }), {exitCode: 3});
  assert.equal(await readFile(lock, 'utf8'), 'other writer');
});

test('reject directory link without writing through it', async t => {
  const {root, dir} = await fixture(t);
  const target = join(root, 'target');
  await mkdir(target);
  await symlink(target, dir, 'junction');
  await assert.rejects(init(root), {exitCode: 3});
  assert.deepEqual(await readdir(target), []);
});

test('reject links in place of state, ignore or lock', async t => {
  const {root, dir, state, ignore} = await fixture(t);
  await init(root);
  for (const file of [join(dir, 'write.lock'), state, ignore]) {
    const original = await readFile(file).catch(() => null);
    if (original) await unlink(file);
    await symlink(root, file, 'junction');
    await assert.rejects(read(root), {exitCode: 3});
    await assert.rejects(init(root), {exitCode: 3});
    await rm(file, {recursive: true});
    if (original) await writeFile(file, original);
  }
});
