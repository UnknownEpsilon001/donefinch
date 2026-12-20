import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'

const MAX_BYTES = 32 * 1024 * 1024
const excluded = /^(\.git|\.donefinch|node_modules)$/i
const device = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i

function problem(message, missing = false) {
  return Object.assign(new Error(message), { exitCode: 3, missing })
}

/** Convert a literal project-relative input to its portable storage form. */
export function normalizePath(value) {
  if (typeof value !== 'string') throw problem('Expected a path')
  const name = process.platform === 'win32' ? value.replaceAll('\\', '/') : value
  if (name.startsWith('/') || /[\p{Cc}\p{Cs}\u2028\u2029\\:*?"<>|]/u.test(name)) {
    throw problem('Choose a literal relative path without control characters or wildcards')
  }
  const parts = name.split('/').filter(p => p && p !== '.')
  if (!parts.length) throw problem('Choose a narrower path than the project root')
  for (const part of parts) {
    if (excluded.test(part) || device.test(part) || /[. ]$/.test(part)) {
      throw problem('Unsupported path component ' + JSON.stringify(part) + '. Narrow the watch.')
    }
  }
  return parts.join('/')
}

// Callers supply the physical project root. Check each ancestor before its child.
async function inspect(root, name) {
  const file = path.join(root, name)
  const info = await fs.lstat(file)
  if (info.isSymbolicLink()) throw problem('Cannot watch a link: ' + name)
  if (!info.isFile() && !info.isDirectory()) throw problem('Unsupported file type: ' + name)
  const rel = path.relative(root, await fs.realpath(file))
  if (!rel || rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) {
    throw problem('Path outside project: ' + name)
  }
  return info
}

function inputError(error, name) {
  if (error.exitCode === 3) return error
  if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
    return problem('Missing: ' + name, true)
  }
  return problem('Cannot read: ' + name)
}

async function inspectPath(root, name) {
  let prefix = ''
  let info
  for (const part of name.split('/')) {
    prefix = prefix ? prefix + '/' + part : part
    info = await inspect(root, prefix)
  }
  return info
}

function sortedWatches(paths) {
  const watches = [...new Set(paths.map(normalizePath))].sort()
  if (watches.length > 32) throw problem('Use at most 32 watches')
  return watches
}

/** Planning permits missing files, but rejects links in existing ancestors. */
export async function normalizeWatches(root, paths) {
  let name = ''
  try {
    const watches = sortedWatches(paths)
    for (name of watches) {
      try {
        await inspectPath(root, name)
      } catch (err) {
        if (err.code !== 'ENOENT') throw err
      }
    }
    return watches
  } catch (err) {
    throw Object.assign(inputError(err, name), { exitCode: 2 })
  }
}

/** Snapshot a bounded tree. Store content digests and portable paths only. */
export async function snapshot(root, watches) {
  const pending = []
  const seen = new Set()
  const hashes = new Map()
  const sorted = sortedWatches(watches)
  if (!sorted.length) throw problem('Declare at least one input')
  let bytes = 0
  let name = ''
  try {
    for (name of sorted) {
      pending.push({ name, info: await inspectPath(root, name) })
    }
    while (pending.length) {
      const entry = pending.pop()
      name = entry.name
      if (seen.has(name)) continue
      seen.add(name)
      const info = entry.info ?? await inspect(root, name)
      const file = path.join(root, name)
      if (info.isDirectory()) {
        const dir = await fs.opendir(file)
        for await (const child of dir) {
          if (seen.size + pending.length >= 4096) throw problem('Too many entries. Narrow the watch.')
          const childName = name + '/' + child.name
          if (normalizePath(childName) !== childName) throw problem('Unsupported path in ' + name)
          pending.push({ name: childName })
        }
        continue
      }
      if (hashes.size >= 500) throw problem('More than 500 files. Narrow the watch.')
      if (bytes + info.size > MAX_BYTES) throw problem('More than 32 MiB. Narrow the watch.')
      const hash = createHash('sha256')
      for await (const chunk of createReadStream(file)) {
        bytes += chunk.length
        if (bytes > MAX_BYTES) throw problem('More than 32 MiB. Narrow the watch.')
        hash.update(chunk)
      }
      hashes.set(name, hash.digest('hex'))
    }
  } catch (err) {
    throw inputError(err, name)
  }
  const files = [...hashes.keys()].sort().map(path => ({ path, sha256: hashes.get(path) }))
  for (const watch of sorted) {
    if (!files.some(f => f.path === watch || f.path.startsWith(watch + '/'))) {
      throw problem('No files in: ' + watch, true)
    }
  }
  const rootDigest = createHash('sha256').update(root).digest('hex')
  const runtime = { platform: process.platform, arch: process.arch, node: process.version, rootDigest }
  return { files, runtime }
}

/** Compare a persisted check record with a new snapshot. */
export function diff(before, after) {
  const changes = []
  const labels = { platform: 'OS', arch: 'Architecture', node: 'Node version', rootDigest: 'Project root' }
  for (const [key, label] of Object.entries(labels)) {
    if (before.runtime[key] !== after.runtime[key]) changes.push(label + ' changed')
  }
  const previous = new Map(before.files.map(f => [f.path, f.sha256]))
  for (const file of after.files) {
    if (!previous.has(file.path)) changes.push('Added: ' + file.path)
    else if (previous.get(file.path) !== file.sha256) changes.push('Changed: ' + file.path)
    previous.delete(file.path)
  }
  for (const removed of previous.keys()) changes.push('Removed: ' + removed)
  return changes
}
