import { usage } from './args.js';
import { auto, configureGlobal, hookOutput } from './auto.js';
import { readHandoff, saveHandoff, clearHandoff } from './handoff.js';
import { readActivity } from './activity.js';
import { normalizeWatches, snapshot, diff } from './inputs.js';
import { setTask, assess } from './model.js';
import { clean, render, renderBrief, renderHandoff, starter } from './report.js';
import { execute } from './run.js';
import { init, read, recover, withWriter, save } from './store.js';

async function stdinHandoff() {
  if (process.stdin.isTTY) throw usage('Pipe a JSON handoff or use named flags. Run donefinch --help.');
  const chunks = [];
  let bytes = 0;
  for await (const chunk of process.stdin) {
    bytes += chunk.length;
    if (bytes > 16384) throw usage('Handoff input exceeds 16 KiB.');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  } catch {
    throw usage('Expected a JSON handoff on stdin. Run donefinch --help.');
  }
}

async function checks(root, tasks) {
  const cache = new Map();
  const rows = [];
  for (const task of tasks) {
    let current;
    if (task.last?.kind === 'exit') {
      const key = JSON.stringify(task.watch);
      if (!cache.has(key)) {
        const value = await snapshot(root, task.watch).catch(error => ({
          error: error.message, missing: error.missing,
        }));
        cache.set(key, value);
      }
      current = cache.get(key);
    }
    rows.push({ task, ...assess(task, current) });
  }
  return rows;
}

async function resume(root, brief) {
  const {result: [rows, saved, activity], provisional, warnings} = await recover(root, tasks =>
    Promise.all([
      checks(root, tasks),
      readHandoff(root, tasks).catch(() => ({
        handoff: null, warnings: ['Handoff unavailable. Ask before continuing.'],
      })),
      readActivity(root).catch(() => ({
        calls: [], warnings: ['Activity unavailable. Verify current files before continuing.'],
      })),
    ]));
  if (provisional) {
    for (const row of rows) {
      if (row.task.last?.kind !== 'exit') continue;
      row.status = 'UNKNOWN';
      row.reasons = ['A writer may be replacing this result.'];
      row.task = {...row.task,last:null};
    }
  }
  if (activity.revision && activity.revision !== saved.revision) {
    activity.calls = [];
    activity.warnings = ['Activity incomplete. Checkpoint mismatch. Verify the current task before continuing.'];
  }
  saved.warnings.unshift(...warnings, ...activity.warnings);
  saved.calls = activity.calls;
  if (saved.handoff?.status === 'complete' && activity.calls.some(call => call.at > saved.handoff.savedAt)) {
    saved.warnings.unshift('Activity after completion. Ask which task to continue.');
  }
  if (brief) {
    // Project-wide history can point at an entirely different interrupted task.
    const h = saved.handoff;
    if (!h || provisional) return renderBrief(saved, rows);
    const files = [...h.files, ...activity.calls.flatMap(call => call.paths)];
    const relevant = rows.filter(({task}) => h.checkIds.includes(task.id) ||
      task.last?.at >= h.savedAt ||
      task.watch.some(path => files.some(file => file === path || file.startsWith(path + '/'))));
    return renderBrief(saved, relevant);
  }
  const report = render(rows);
  if (!saved.revision && !saved.calls.length && !saved.warnings.length) return report;
  return renderHandoff(saved, report);
}

async function check(root, op, state, now) {
  const task = state.tasks.find(item => item.id === op.id);
  if (!task) throw usage('Unknown requirement. Run donefinch set first.');
  if (!task.watch.length) throw usage('Declare at least one --watch PATH with donefinch set first.');

  async function record(result) {
    task.last = { ...result, at: now() };
    await save(root, state);
  }
  async function fail(kind, reason) {
    await record({ kind });
    throw Object.assign(new Error(`UNKNOWN ${task.id}: ${reason}`), { exitCode: 3 });
  }

  // A crash after this point must not leave an older passing result in place.
  await record({ kind: 'running' });
  let before;
  try {
    before = await snapshot(root, task.watch);
  } catch (error) {
    return fail('input-error', error.message);
  }
  const result = await execute(op.program, op.args, root);
  if (result.kind === 'spawn-error') return fail(result.kind, 'Could not start program. Check PATH and permissions.');
  if (result.kind === 'interrupted') return fail(result.kind, 'Check interrupted.');
  let after;
  try {
    after = await snapshot(root, task.watch);
  } catch (error) {
    return fail('input-error', error.message);
  }
  const changes = diff(before, after);
  if (changes.length) return fail('inputs-changed', 'Inputs changed during check. ' + changes[0]);
  await record({ ...result, ...after });
  console.log(`${result.code === 0 ? 'PASSED' : 'FAILED'} ${task.id} (exit ${result.code})`);
  return result.code === 0 ? 0 : 1;
}

/** Dispatch a validated operation against a physical project root. */
export async function dispatch(op, { root, now = () => new Date().toISOString() }) {
  switch (op.command) {
    case 'init':
      await init(root);
      console.log('Donefinch ready in ' + clean(root));
      if (op.auto) console.log(await auto(root, 'on'));
      else console.log('For automatic SessionStart reports in trusted projects, run donefinch auto on.\n\n' + starter);
      return 0;
    case 'global':
      console.log(await configureGlobal(op.action));
      return 0;
    case 'auto':
      console.log(await auto(root, op.action));
      return 0;
    case 'handoff': {
      if (op.action === 'show') {
        const {result, warnings} = await recover(root, tasks => readHandoff(root, tasks));
        result.warnings.unshift(...warnings);
        console.log(renderHandoff(result));
      }
      else if (op.action === 'clear') {
        const result = await clearHandoff(root, op.input.revision);
        for (const warning of result.warnings) console.error(warning);
        console.log('Cleared handoff at revision ' + result.revision);
      } else {
        const result = await saveHandoff(root, op.stdin ? await stdinHandoff() : op.input);
        for (const warning of result.warnings) console.error(warning);
        console.log('Saved handoff revision ' + result.revision);
      }
      return 0;
    }
    case 'resume': {
      const report = await resume(root, op.hook || op.brief);
      console.log(op.hook ? JSON.stringify(hookOutput(report)) : report);
      return 0;
    }
    case 'set':
    case 'check':
      return withWriter(root, async () => {
        const state = await read(root, { locked: true });
        if (op.command === 'check') return check(root, op, state, now);
        const watch = await normalizeWatches(root, op.watch);
        const updated = setTask(state, { id: op.id, title: op.title, watch });
        if (updated !== state) await save(root, updated);
        console.log(`${updated === state ? 'Unchanged' : 'Saved'} ${op.id} (${watch.length} watched paths)`);
        return 0;
      });
    default:
      throw usage('Unknown command. Run donefinch --help.');
  }
}
