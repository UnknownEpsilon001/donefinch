import { execFile } from 'node:child_process';
import { lstat, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify, isDeepStrictEqual } from 'node:util';
import { normalizePath, snapshot } from './inputs.js';
import { read, withWriter, writeHandoff } from './store.js';
import { activityWatermark, checkpointActivity } from './activity.js';

const maxBytes = 16 * 1024;
const fields = ['goal', 'status', 'next', 'done', 'decisions', 'blockers', 'files', 'checkIds'];
const secret = /(?:password|passwd|api[_-]?key|token|secret|authorization)\s*[:=]\s*\S|bearer\s+\S+|(?:sk-|gh[pousr]_|github_pat_|AKIA)[\w-]{16,}|-----BEGIN .*PRIVATE KEY|:\/\/[^/\s]+:[^/\s]+@/i;

function invalid(message) {
  throw Object.assign(new Error(message), {exitCode: 2});
}

const unsafePath = /(?:^|[\s"'(])(?:[A-Za-z]:[\\/]|\\\\|\/(?:home|Users|root|etc|tmp|var|opt|private)\/)|(?:^|[\s"'(\\/])\.\.[\\/]/i;

function text(value) {
  if (typeof value !== 'string' || !value.trim() || [...value].length > 300 ||
      /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\p{Bidi_Control}]/u.test(value) || secret.test(value) || unsafePath.test(value)) {
    invalid('Use single-line handoff text without credentials or outside paths (1–300 characters).');
  }
  return value;
}

function list(value = [], limit = 5) {
  if (!Array.isArray(value) || value.length > limit) invalid('Expected a handoff list of at most ' + limit + ' entries.');
  return value.map(text);
}

function summary(input) {
  const {status = 'active', next = ''} = input;
  if (!['active', 'blocked', 'complete'].includes(status)) invalid('Expected active, blocked or complete.');
  if (status === 'complete' && next !== '') invalid('Omit next for completed work.');
  if (status === 'active' || next !== '') text(next);
  const files = [...new Set(list(input.files, 16).map(value => {
    try { return normalizePath(value); } catch { invalid('Use project-relative handoff files.'); }
  }))].sort();
  const checkIds = list(input.checkIds, 50);
  if (checkIds.some(id => !/^[a-z][a-z0-9-]{0,39}$/.test(id))) invalid('Invalid check ID.');
  return {goal: text(input.goal), status, next, done: list(input.done), decisions: list(input.decisions),
    blockers: list(input.blockers), files, checkIds};
}

// Git is optional. Avoid shell expansion, interactive prompts and Windows cwd executable lookup.
async function git(root, ...args) {
  try {
    const { stdout } = await promisify(execFile)('git', ['-C', root, ...args], {
      cwd: dirname(process.execPath), timeout: 1200, maxBuffer: 2048, windowsHide: true,
      env: {...process.env, GIT_TERMINAL_PROMPT: '0', GIT_NO_LAZY_FETCH: '1'},
    });
    return text(stdout.trim());
  } catch { return null; }
}

async function gitContext(root) {
  const [branch, commit] = await Promise.all([
    git(root, 'symbolic-ref', '--short', '-q', 'HEAD'),
    git(root, 'rev-parse', '--verify', 'HEAD'),
  ]);
  return {branch, commit};
}

async function fingerprints(root, files) {
  if (!files.length) return [];
  const current = await snapshot(root, files);
  if (!isDeepStrictEqual(current.files.map(f => f.path), files)) invalid('Use individual handoff files, not directories.');
  return current.files.map(f => f.sha256);
}

function valid(record) {
  const {schema, revision, savedAt, workspace: scope, ...rest} = record;
  if (schema !== 1 || !Number.isSafeInteger(revision) || revision < 1) return false;
  if (record.cleared === true) return isDeepStrictEqual(record, {schema, revision, cleared: true});
  if (new Date(savedAt).toISOString() !== savedAt || !isDeepStrictEqual(summary(rest), rest)) return false;
  const {branch, commit, digests} = scope;
  return isDeepStrictEqual(scope, {branch, commit, digests}) &&
    (branch === null || text(branch) === branch) &&
    (commit === null || /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(text(commit))) &&
    Array.isArray(digests) && digests.length === rest.files.length &&
    digests.every(v => /^[a-f0-9]{64}$/.test(text(v)));
}

async function load(root) {
  const path = join(root, '.donefinch', 'handoff.json');
  try {
    const entry = await lstat(path);
    if (entry.isFile() && entry.nlink === 1 && entry.size <= maxBytes) {
      const bytes = await readFile(path);
      if (bytes.length <= maxBytes) {
        const record = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes));
        if (valid(record)) return record;
      }
    }
  } catch (error) {
    if (error.code === 'ENOENT') return {revision: 0, cleared: true};
  }
  throw Object.assign(new Error('Invalid or unreadable .donefinch/handoff.json. Back it up before recovery.'), {exitCode: 3});
}

function result(record, warnings = []) {
  return {revision: record.revision, handoff: record.cleared ? null : record, warnings};
}

export async function readHandoff(root, tasks) {
  if (!tasks) tasks = (await read(root)).tasks;
  const record = await load(root);
  if (record.cleared) return result(record);
  const warnings = [];
  if (record.checkIds.some(id => !tasks.some(task => task.id === id))) warnings.push('Referenced checks missing.');
  const previous = record.workspace;
  const current = await gitContext(root);
  if (current.branch !== previous.branch) warnings.push('Branch changed or unavailable. Confirm the task before continuing.');
  if (current.commit !== previous.commit) warnings.push('Commit changed or unavailable.');
  try {
    const digests = await fingerprints(root, record.files);
    record.files.forEach((file, index) => {
      if (previous.digests[index] !== digests[index]) warnings.push('Changed: ' + file);
    });
  } catch {
    warnings.push('Cannot verify workspace. Review missing or unreadable handoff files before continuing.');
  }
  return result(record, warnings);
}

async function update(root, expected, data, newTask = false) {
  return withWriter(root, async () => {
    const {tasks} = await read(root, {locked: true});
    const previous = await load(root);
    if (previous.revision !== expected || !Number.isSafeInteger(expected + 1)) {
      invalid('Handoff revision conflict. Run donefinch handoff show and reconcile changes before retrying.');
    }
    const watermark = await activityWatermark(root).catch(() => null);
    const record = {schema: 1, revision: expected + 1};
    if (data) {
      if (data.checkIds.some(id => !tasks.some(task => task.id === id))) invalid('Unknown handoff check ID.');
      const workspace = {...await gitContext(root), digests: await fingerprints(root, data.files)};
      Object.assign(record, data, {savedAt: new Date().toISOString(), workspace});
    } else {
      // Keep a tombstone so a stale writer cannot resurrect cleared work.
      record.cleared = true;
    }
    const bytes = Buffer.from(JSON.stringify(record) + '\n');
    if (bytes.length > maxBytes) invalid('Handoff exceeds 16 KiB. Shorten the summary.');
    await writeHandoff(root, bytes);
    try {
      if (watermark === null) throw new Error();
      await checkpointActivity(root, record.revision, {
        watermark, clear: !data, complete: data?.status === 'complete',
        newTask: newTask || previous.status === 'complete',
      });
    } catch {
      return result(record, ['Handoff updated but activity cleanup failed. Review local activity.']);
    }
    return result(record);
  });
}

export async function saveHandoff(root, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      (input.newTask !== undefined && typeof input.newTask !== 'boolean') ||
      Object.keys(input).some(key => key !== 'revision' && key !== 'newTask' && !fields.includes(key))) invalid('Unexpected handoff field.');
  return update(root, input.revision === undefined ? 0 : input.revision, summary(input), input.newTask);
}

export async function clearHandoff(root, expectedRevision) {
  return update(root, expectedRevision);
}
