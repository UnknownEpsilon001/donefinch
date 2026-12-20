import { lstat, mkdir, open, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { validate } from './model.js';

const MAX_BYTES = 8 * 1024 * 1024;
const IGNORE = '*\n';
const owned = new Map();
const busy = 'Donefinch busy. Use read-only recovery. Never remove or move the lock. Ask the user before repairs.';
const partial = 'Incomplete .donefinch directory. Retry or move it aside for inspection.';
const oversized = 'Donefinch state exceeds 8 MiB. Narrow the watched inputs.';

function fail(message, exitCode = 3) {
  throw Object.assign(new Error(message), { exitCode });
}

// Do not expose absolute project paths from OS errors.
async function io(operation) {
  try {
    return await operation();
  } catch (error) {
    if (error.exitCode) throw error;
    fail('Cannot access Donefinch state. Check directory permissions and free space.');
  }
}

async function info(path) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function directory(root) {
  const dir = join(root, '.donefinch');
  const entry = await info(dir);
  if (!entry) fail('Run donefinch init in the project root first.', 2);
  if (!entry.isDirectory() || entry.isSymbolicLink()) fail('Expected a local .donefinch directory without links.');
  return dir;
}

async function checkIgnore(dir) {
  const path = join(dir, '.gitignore');
  const entry = await info(path);
  if (!entry?.isFile() || entry.size !== IGNORE.length || await readFile(path, 'utf8') !== IGNORE) {
    fail('Expected .donefinch/.gitignore containing a single * and newline. Check for incomplete setup.');
  }
}

async function readState(dir) {
  await checkIgnore(dir);
  const path = join(dir, 'state.json');
  const entry = await info(path);
  if (!entry?.isFile()) fail(partial);
  if (entry.size > MAX_BYTES) fail(oversized);
  const bytes = await readFile(path);
  if (bytes.length > MAX_BYTES) fail(oversized);
  let parsed;
  try {
    parsed = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes));
  } catch {
    fail('Invalid .donefinch/state.json. Back up the directory before recovery.');
  }
  return validate(parsed);
}

export function read(root, { locked = false } = {}) {
  return io(async () => {
    const dir = await directory(root);
    const lock = join(dir, 'write.lock');
    if (!locked && await info(lock)) fail(busy);
    const state = await readState(dir);
    if (!locked && await info(lock)) fail(busy);
    return state;
  });
}

// Read-only recovery may inspect the last atomic snapshots while a check owns
// the lock. Keep the stricter reader above for all mutations.
export function recover(root, inspect) {
  return io(async () => {
    const dir = await directory(root);
    async function stamp() {
      await directory(root);
      await checkIgnore(dir);
      const files = await Promise.all(['state.json','handoff.json','write.lock']
        .map(name => info(join(dir,name))));
      return {
        busy: !!files[2],
        version: JSON.stringify(files.map(s => s && [s.ino,s.size,s.ctimeMs,s.mtimeMs])),
      };
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      const before = await stamp();
      const state = await readState(dir).catch(() => null);
      const result = await inspect(state?.tasks ?? []);
      const after = await stamp();
      const changed = before.version !== after.version;
      if (changed && !attempt) continue;
      const provisional = changed || before.busy || after.busy;
      const warnings = [];
      if (provisional) warnings.push('Provisional. Read-only. Never remove or move locks. Skip saves. Ask before repairs.');
      if (!state) warnings.push('Checks unavailable. Inspect local state before continuing.');
      return {result, provisional, warnings};
    }
  });
}

async function acquire(dir) {
  const lock = join(dir, 'write.lock');
  const token = randomUUID();
  try {
    await writeFile(lock, token, {flag: 'wx', mode: 0o600});
    owned.set(lock, token);
    return {lock, token};
  } catch (error) {
    if (error.code === 'EEXIST' || await info(lock)) fail(busy);
    throw error;
  }
}

async function assertOwned(lock, token) {
  const entry = await info(lock);
  if (!token || !entry?.isFile() || entry.size !== token.length || await readFile(lock, 'utf8') !== token) {
    fail('Donefinch writer lock changed during the operation. Inspect .donefinch before retrying.');
  }
}

export async function withWriter(root, fn) {
  const {lock, token} = await io(async () => acquire(await directory(root)));
  try {
    return await fn();
  } finally {
    if (owned.get(lock) === token) owned.delete(lock);
    await io(async () => {
      await directory(root);
      await assertOwned(lock, token);
      await unlink(lock);
    });
  }
}

// Same directory keeps the replacement on the same filesystem.
async function replace(dir, state) {
  const bytes = Buffer.from(JSON.stringify(validate(state)) + '\n');
  if (bytes.length > MAX_BYTES) fail(oversized);
  await atomicWrite(dir, 'state.json', bytes);
}

export function writeHandoff(root, bytes) {
  return io(async () => {
    const dir = await directory(root);
    const lock = join(dir, 'write.lock');
    await assertOwned(lock, owned.get(lock));
    await checkIgnore(dir);
    const existing = await info(join(dir, 'handoff.json'));
    if (existing && (!existing.isFile() || existing.nlink !== 1)) fail('Unsafe handoff file.');
    await atomicWrite(dir, 'handoff.json', bytes);
  });
}

async function atomicWrite(dir, name, bytes) {
  const path = join(dir, name);
  const temp = join(dir, randomUUID() + '.tmp');
  const handle = await open(temp, 'wx', 0o600);
  try {
    try {
      await handle.writeFile(bytes);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temp, path);
  } catch (error) {
    await unlink(temp);
    throw error;
  }
}

/** Call inside withWriter, after reading the latest state with {locked:true}. */
export function save(root, state) {
  return io(async () => {
    const dir = await directory(root);
    const lock = join(dir, 'write.lock');
    await assertOwned(lock, owned.get(lock));
    await readState(dir);
    await replace(dir, state);
  });
}

export function init(root) {
  return io(async () => {
    const dir = join(root, '.donefinch');
    let fresh = true;
    try {
      await mkdir(dir, {mode: 0o700});
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      fresh = false;
    }
    return withWriter(root, async () => {
      if (fresh) {
        await writeFile(join(dir, '.gitignore'), IGNORE, {flag: 'wx', mode: 0o600});
        await replace(dir, {schema: 1, tasks: []});
      } else {
        await readState(dir);
      }
      return fresh;
    });
  });
}
