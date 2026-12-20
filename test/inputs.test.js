import assert from 'node:assert/strict'
import { test } from 'node:test'
import fs, { mkdtemp, realpath, mkdir, writeFile, utimes, rm, symlink, unlink, truncate, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { normalizeWatches, snapshot, diff } from '../src/inputs.js'

async function fixture(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'donefinch input ทดลอง ')))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(join(root, 'src'))
  return root
}

test('normalize scoped file names and allow plans for future files', async t => {
  const root = await fixture(t)
  assert.deepEqual(await normalizeWatches(root, ['z', './src//test', 'src/test', 'a']), ['a', 'src/test', 'z'])
  assert.deepEqual(await normalizeWatches(root, []), [])
  const invalid = ['', '/', 'C:/app', 'C:app', '\\\\server\\app', '.', './', 'a/../b', 'a\n', 'a:b', 'a/*', '?.js',
    'a/.GIT/x', 'a/.donefinch', 'node_MODULES/b', 'a/\u001b']
  for (const item of invalid) {
    await assert.rejects(normalizeWatches(root, [item]), { exitCode: 2 })
  }
  if (process.platform === 'win32') {
    assert.deepEqual(await normalizeWatches(root, ['src\\file']), ['src/file'])
  } else {
    await assert.rejects(normalizeWatches(root, ['src\\file']), { exitCode: 2 })
  }
  await assert.rejects(normalizeWatches(root, Array.from({length: 33}, (_, i) => 'f' + i)), {exitCode: 2})
})

test('byte changes, runtime drift and directory membership matter, mtime does not', async t => {
  const root = await fixture(t)
  const file = join(root, 'src', 'file')
  const take = () => snapshot(root, ['src', 'src/file'])
  await writeFile(file, 'abc')
  await utimes(file, 100, 100)
  const initial = await take()
  assert.deepEqual(initial.files, [{path: 'src/file', sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'}])
  await writeFile(file, 'xyz')
  await utimes(file, 100, 100)
  assert.deepEqual(diff(initial, await take()), ['Changed: src/file'])
  await writeFile(file, 'abc')
  await utimes(file, 300, 300)
  assert.deepEqual(diff(initial, await take()), [])
  const newFile = join(root, 'src', '.hidden')
  await writeFile(newFile, '')
  const more = await take()
  assert.deepEqual(diff(initial, more), ['Added: src/.hidden'])
  assert.deepEqual(diff(more, initial), ['Removed: src/.hidden'])
  more.runtime.node = 'v1.0.0'
  assert.match(diff(more, await take())[0], /Node/)
  await unlink(file)
  await assert.rejects(take(), {missing: true})
  await unlink(newFile)
  await assert.rejects(snapshot(root, ['src']), {missing: true})
})

test('a link inside a watched tree blocks both traversal and explicit watches', async t => {
  const root = await fixture(t)
  const outside = await fixture(t)
  await symlink(outside, join(root, 'src', 'link'), process.platform === 'win32' ? 'junction' : 'dir')
  await assert.rejects(normalizeWatches(root, ['src/link/child']), {exitCode: 2})
  await assert.rejects(snapshot(root, ['src']), /link/i)
})

test('an excluded directory fails the snapshot instead of silently skipping children', async t => {
  const root = await fixture(t)
  await mkdir(join(root, 'src', 'node_modules'))
  await assert.rejects(snapshot(root, ['src']), /node_modules/)
})

test('an inaccessible folder is unknown, not missing, and hides OS details', async t => {
  const root = await fixture(t)
  t.mock.method(fs, 'opendir', async () => {
    throw Object.assign(new Error('private OS details'), { code: 'EACCES' })
  })
  await assert.rejects(snapshot(root, ['src']), { message: 'Cannot read: src', missing: false })
})

test('limit bytes and count distinct files once', async t => {
  const root = await fixture(t)
  const file = join(root, 'src', 'a')
  await writeFile(file, '')
  await truncate(file, 32 * 1024 * 1024 + 1)
  assert.ok((await stat(file)).size > 32 * 1024 * 1024)
  await assert.rejects(snapshot(root, ['src']), /32 MiB/)
  await truncate(file, 0)
  for (let i = 0; i < 500; i += 25) {
    await Promise.all(Array.from({length: 25}, (_, j) => writeFile(join(root, 'src', String(i+j)), '')))
  }
  await assert.rejects(snapshot(root, ['src']), /500/)
})
