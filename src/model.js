import { diff, normalizePath } from './inputs.js';

export const EXIT = Object.freeze({ OK: 0, FAILED: 1, USAGE: 2, ERROR: 3 });

const markers = new Map([
  ['running', 'Previous check did not finish'],
  ['interrupted', 'Check interrupted'],
  ['inputs-changed', 'Inputs changed during the check'],
  ['input-error', 'Could not read declared inputs'],
  ['spawn-error', 'Could not start check'],
]);
const control = /[\p{Cc}\p{Zl}\p{Zp}]/u;
const validId = id => typeof id === 'string' && /^[a-z][a-z0-9-]{0,39}$/.test(id);
const validTitle = title => typeof title === 'string' && !control.test(title) &&
  title.trim().length > 0 && [...title.trim()].length <= 160;
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

function fields(value, keys) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function canonical(path) {
  if (typeof path !== 'string' || control.test(path)) return false;
  try {
    return normalizePath(path) === path;
  } catch {
    return false;
  }
}

function validLast(last, watch) {
  if (last === null) return true;
  if (!last || typeof last.at !== 'string' || !Number.isFinite(Date.parse(last.at)) ||
      new Date(last.at).toISOString() !== last.at) return false;
  if (markers.has(last.kind)) return fields(last, ['kind', 'at']);
  if (last.kind !== 'exit' || !fields(last, ['kind', 'at', 'code', 'runtime', 'files']) ||
      !Number.isSafeInteger(last.code) || last.code < 0) return false;

  const { files, runtime } = last;
  if (!fields(runtime, ['node', 'platform', 'arch', 'rootDigest']) || !digest(runtime.rootDigest) ||
      !['node', 'platform', 'arch'].every(key => typeof runtime[key] === 'string' &&
        /^[a-zA-Z0-9._+-]{1,128}$/.test(runtime[key]))) return false;

  if (!Array.isArray(files) || !files.length || files.length > 500 || !watch.length) return false;
  const covers = (path, input) => path === input || path.startsWith(input + '/');
  return files.every((file, i) => fields(file, ['path', 'sha256']) && canonical(file.path) &&
    digest(file.sha256) && (!i || files[i - 1].path < file.path) &&
    watch.some(input => covers(file.path, input))) &&
    watch.every(input => files.some(file => covers(file.path, input)));
}

function validTask(task) {
  return fields(task, ['id', 'title', 'watch', 'last']) && validId(task.id) &&
    validTitle(task.title) && task.title === task.title.trim() &&
    Array.isArray(task.watch) && task.watch.length <= 32 &&
    task.watch.every((path, i, paths) => canonical(path) && (!i || paths[i - 1] < path)) &&
    validLast(task.last, task.watch);
}

/** Accept only the complete v1 shape, even when reading a local file. */
export function validate(state) {
  if (!fields(state, ['schema', 'tasks']) || state.schema !== 1 || !Array.isArray(state.tasks) ||
      state.tasks.length > 50 || !state.tasks.every(validTask) ||
      new Set(state.tasks.map(task => task.id)).size !== state.tasks.length) {
    throw Object.assign(new Error('Invalid or unsupported Donefinch state. Back up .donefinch before recovery.'), { exitCode: 3 });
  }
  return state;
}

function usage(message) {
  throw Object.assign(new Error(message), { exitCode: 2 });
}

export function setTask(state, { id, title, watch = [] }) {
  if (!validId(id)) usage('Use a lowercase ID starting with a letter, up to 40 letters, digits or hyphens.');
  if (!validTitle(title)) usage('Use a one-line title of 1 to 160 characters.');
  if (!Array.isArray(watch) || watch.length > 32) usage('Use up to 32 watches per check.');
  let paths;
  try {
    paths = [...new Set(watch.map(path => normalizePath(path)))].sort();
  } catch (error) {
    usage(error.message);
  }
  const next = { id, title: title.trim(), watch: paths, last: null };
  const tasks = [...state.tasks];
  const index = tasks.findIndex(task => task.id === id);
  if (index === -1) {
    if (tasks.length >= 50) usage('This project already has 50 requirements.');
    tasks.push(next);
  } else {
    const previous = tasks[index];
    if (previous.title === next.title && previous.watch.length === paths.length &&
        paths.every((path, i) => path === previous.watch[i])) return state;
    tasks[index] = next;
  }
  return { schema: 1, tasks };
}

export function assess({ last }, current) {
  if (!last) return { status: 'UNTESTED', reasons: ['No recorded check'] };
  if (markers.has(last.kind)) return { status: 'UNKNOWN', reasons: [markers.get(last.kind)] };
  if (!current || current.error) {
    return { status: current?.missing ? 'STALE' : 'UNKNOWN', reasons: [current?.error || 'Inputs unavailable'] };
  }
  const reasons = diff(last, current);
  if (reasons.length) return { status: 'STALE', reasons };
  return { status: last.code === 0 ? 'PASSED' : 'FAILED', reasons: ['Declared inputs unchanged'] };
}
