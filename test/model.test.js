import test from 'node:test';
import assert from 'node:assert/strict';
import { assess, setTask, validate } from '../src/model.js';

const sha256 = 'a'.repeat(64);
const at = '2026-01-01T00:00:00.000Z';
const runtime = { node: process.version, platform: 'linux', arch: 'x64', rootDigest: sha256 };
const files = ['a', 'b/c'].map(path => ({ path, sha256 }));
const last = { at, kind: 'exit', code: 0, files, runtime };
const task = { id: 'auth', title: 'Login', watch: ['a', 'b'], last };
const state = { schema: 1, tasks: [task] };

test('definitions preserve evidence only when equivalent and keep insertion order', () => {
  const same = setTask(state, { ...task, watch: ['b', 'a', 'b'] });
  assert.deepEqual(same, state);
  const next = setTask(same, { id: 'later', title: ' UI ', watch: [] });
  assert.deepEqual(next.tasks[1], { id: 'later', title: 'UI', watch: [], last: null });
  for (const change of [{ title: 'New' }, { watch: ['a'] }]) {
    const changed = setTask(next, { ...task, ...change });
    assert.equal(changed.tasks[0].last, null);
    assert.equal(changed.tasks[1].id, 'later');
  }
  assert.equal(state.tasks.length, 1);
  assert.equal(state.tasks[0].last.code, 0);
});

test('set rejects bad IDs, control characters, invalid paths and excessive inputs', () => {
  for (const change of [
    { id: 'A' }, { id: '1' }, { id: 'x'.repeat(41) }, { title: ' ' },
    { title: 'bad\n' }, { title: 'a\x1b[31m' }, { title: 'x'.repeat(161) },
    { watch: ['../file'] }, { watch: Array.from({length: 33}, (_, i) => String(i)) },
  ]) assert.throws(() => setTask(state, { ...task, ...change }), { exitCode: 2 });
  const full = { schema: 1, tasks: Array.from({length: 50}, (_, i) => ({...task, id: 'id' + i})) };
  assert.equal(validate(full), full);
  assert.throws(() => setTask(full, task), { exitCode: 2 });
});

test('validate rejects unknown schema, field injection and forged file coverage', () => {
  assert.equal(validate(state), state);
  for (const bad of [null, {}, { ...state, schema: 2 }, { ...state, command: 'echo' }, { ...state, tasks: [task, task] }])
    assert.throws(() => validate(bad), { exitCode: 3 });
  for (const change of [
    { watch: ['b', 'a'] }, { watch: ['a', 'a'] }, { watch: ['a', '../b'] },
    { title: 'unsafe\r' }, { id: 1 }, { last: { kind: 'unknown', at } },
    { last: { ...last, files: [files[0]] } }, { last: { ...last, code: -1 } },
    { last: { ...last, files: [files[0], { path: 'bad', sha256 }] } },
    { last: { ...last, files: [...files].reverse() } },
    { last: { ...last, runtime: { ...runtime, rootDigest: 'bad' } } },
    { last: { ...last, at: '2026-02-31T10:00:00.000Z' } },
    { last: { ...last, args: [] } },
  ]) assert.throws(() => validate({schema: 1, tasks: [{ ...task, ...change }]}), { exitCode: 3 });
});

test('assessment respects markers, input availability, drift and exit code', () => {
  assert.equal(assess({...task, last: null}).status, 'UNTESTED');
  for (const kind of ['running', 'interrupted', 'inputs-changed', 'input-error', 'spawn-error']) {
    const marked = { ...task, last: { kind, at } };
    validate({ schema: 1, tasks: [marked] });
    assert.equal(assess(marked).status, 'UNKNOWN');
  }
  assert.equal(assess(task, { error: 'unreadable' }).status, 'UNKNOWN');
  assert.equal(assess(task, { error: 'missing a', missing: true }).status, 'STALE');
  assert.equal(assess(task, {files, runtime}).status, 'PASSED');
  const failed = {...task, last: {...last, code: 7}};
  assert.equal(assess(failed, {files, runtime}).status, 'FAILED');
  assert.equal(assess(failed, {files, runtime: {...runtime, arch: 'arm64'}}).status, 'STALE');
});
