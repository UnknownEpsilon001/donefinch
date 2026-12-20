import test from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../src/args.js';

test('help, version, init and automatic mode', () => {
  for (const argv of [[], ['--help'], ['-h']]) assert.equal(parse(argv).command, 'help');
  assert.equal(parse(['--version']).command, 'version');
  assert.deepEqual(parse(['init', '--auto']), { command: 'init', auto: true });
  for (const action of ['on', 'off', 'status']) {
    assert.deepEqual(parse(['auto', action]), { command: 'auto', action });
  }
});

test('watch paths and wrapped command arguments remain separate', () => {
  assert.deepEqual(parse(['set', 'a-1', ' Test me ', '--watch', 'one', '--watch', 'two files']), {
    command: 'set', id: 'a-1', title: 'Test me', watch: ['one', 'two files'],
  });
  const args = ['', '--', '--watch', 'two files', 'a&b', '--version'];
  assert.deepEqual(parse(['check', 'a', '--', 'node', ...args]), {
    command: 'check', id: 'a', program: 'node', args,
  });
});

test('usage errors fail before writes', () => {
  for (const argv of [
    ['unknown'], ['--version', '--version'], ['resume', '--help'], ['init', '--auto', '--auto'],
    ['auto'], ['auto', 'start'], ['auto', 'on', 'on'], ['set'], ['set', 'A', 'Title'],
    ['set', 'a', 'x'.repeat(161)], ['set', 'a', '  '], ['set', 'a', '\nx'],
    ['set', 'a', 'x', '--watch'], ['set', 'a', 'x', '--watch', '--watch'],
    ['set', 'a', 'x', '--no'], ['check'], ['check', 'a', 'node'], ['check', 'a', '--'],
    ['check', 'a', '--', ''], ['check', 'a', '--', '--'],
  ]) assert.throws(() => parse(argv), { exitCode: 2 }, JSON.stringify(argv));
});
