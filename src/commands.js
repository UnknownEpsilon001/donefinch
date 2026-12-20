import { usage } from './args.js';
import { auto, configureGlobal, hookOutput } from './auto.js';
import { readHandoff, saveHandoff, clearHandoff } from './handoff.js';
import { normalizeWatches, snapshot, diff } from './inputs.js';
import { setTask, assess } from './model.js';
import { clean, render, renderBrief, renderHandoff, starter } from './report.js';
import { execute } from './run.js';
import { init, read, withWriter, save } from './store.js';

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

async function resume(root, brief) {
  const { tasks } = await read(root);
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
  let saved;
  try {
    saved = await readHandoff(root);
  } catch {
    return 'Handoff unavailable. Ask before continuing. Inspect it with donefinch handoff show.\n' +
      (brief ? renderBrief(null, rows) : render(rows));
  }
  if (brief) return renderBrief(saved, rows);
  const report = render(rows);
  if (!saved.revision) return report;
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
      if (op.action === 'show') console.log(renderHandoff(await readHandoff(root)));
      else if (op.action === 'clear') {
        const result = await clearHandoff(root, op.input.revision);
        console.log('Cleared handoff at revision ' + result.revision);
      } else {
        const result = await saveHandoff(root, op.stdin ? await stdinHandoff() : op.input);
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
