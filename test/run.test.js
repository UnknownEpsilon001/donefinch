import test from 'node:test';
import assert from 'node:assert/strict';
import { execute } from '../src/run.js';

test('passes literal arguments to a native child, without shell interpolation', async () => {
  const literal = 'a & b | $HOME ; * "quoted"';
  const args = ['-e', `process.exit(process.argv[1] === ${JSON.stringify(literal)} ? 0 : 9)`, '--', literal];
  assert.deepEqual(await execute(process.execPath, args, process.cwd()), { kind: 'exit', code: 0 });
});

test('distinguishes failed checks, missing executables and interruptions', async () => {
  const signals = ['SIGINT', 'SIGTERM'];
  const count = () => signals.map(signal => process.listenerCount(signal));
  const previous = count();
  assert.deepEqual(await execute(process.execPath, ['-e', 'process.exit(7)'], process.cwd()), {
    kind: 'exit', code: 7,
  });
  assert.deepEqual(await execute('donefinch-nonexistent-program-123', [], process.cwd()), {
    kind: 'spawn-error',
  });
  const check = execute(process.execPath, ['-e', 'setTimeout(()=>{},5000)'], process.cwd());
  process.emit('SIGTERM', 'SIGTERM');
  assert.deepEqual(await check, { kind: 'interrupted' });
  assert.deepEqual(count(), previous);
});
