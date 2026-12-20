import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, mkdir, readFile, writeFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { init } from '../src/store.js';
import { auto, hookOutput } from '../src/auto.js';
import { parse } from '../src/args.js';
import { readActivity, recordActivity } from '../src/activity.js';

test('setup repairs duplicate managed hooks without touching custom entries', async t => {
  const root = await project(t);
  await auto(root,'on');
  const path = join(root,'.codex/hooks.json');
  const config = JSON.parse(await readFile(path,'utf8'));
  const custom = {hooks:[{type:'command',command:'echo user'}]};
  for (const groups of Object.values(config.hooks)) groups.push(custom,groups[0]);
  await writeFile(path,JSON.stringify(config));
  await auto(root,'on');
  for (const groups of Object.values(JSON.parse(await readFile(path,'utf8')).hooks)) {
    assert.equal(groups.length,2);
    assert.deepEqual(groups[1],custom);
  }
});

test('relocated plugin paths can be refreshed and removed without touching customized code', async t => {
  const root = await project(t);
  await auto(root,'on');
  const path = join(root,'.opencode/plugins/donefinch.js');
  const current = await readFile(path,'utf8');
  const old = current.replace(JSON.stringify(process.execPath),JSON.stringify(join(root,'old','node')));
  assert.notEqual(old,current);
  await writeFile(path,old);
  assert.match(await auto(root,'status'),/OpenCode plugin: upgrade available/);
  await auto(root,'on');
  assert.equal(await readFile(path,'utf8'),current);
  await writeFile(path,old+'\n// user code');
  await auto(root,'off');
  assert.equal(await readFile(path,'utf8'),old+'\n// user code');
  await writeFile(path,old);
  await auto(root,'off');
  await assert.rejects(readFile(path),{code:'ENOENT'});
});

test('older oversized settings allow removal of managed hooks only', async t => {
  const root = await project(t);
  const path = join(root,'.codex/hooks.json');
  await auto(root,'on');
  const config = JSON.parse(await readFile(path,'utf8'));
  config.notes = 'a'.repeat(1024*1024-32);
  await writeFile(path,JSON.stringify(config,null,2));
  await auto(root,'off');
  const restored = JSON.parse(await readFile(path,'utf8'));
  assert.equal(restored.hooks,undefined);
  assert.ok(restored.notes === config.notes);
});

test('near-limit settings never grow beyond the removable size', async t => {
  const root = await project(t);
  const file = join(root,'.codex/hooks.json');
  await mkdir(join(root,'.codex'));
  const original = JSON.stringify({notes:'a'.repeat(1024*1024-32)});
  await writeFile(file,original);
  await assert.rejects(auto(root,'on'),/oversized/i);
  assert.equal(await readFile(file,'utf8'),original);
});

test('a negated ignore rule cannot expose the machine-specific plugin', async t => {
  const root = await project(t);
  const dir = join(root,'.opencode/plugins');
  await mkdir(dir,{recursive:true});
  await writeFile(join(dir,'.gitignore'),'*.js\n!donefinch.js\n');
  assert.match(await auto(root,'on'),/plugin skipped/);
  await assert.rejects(readFile(join(dir,'donefinch.js')),{code:'ENOENT'});
});

test('status reports latest observation even with an older unfinished command', async t => {
  const root = await project(t);
  const event = {client:'codex',session:'trial',kind:'command',phase:'before'};
  await recordActivity(root,{...event,call:'a'});
  await recordActivity(root,{...event,call:'b'});
  await recordActivity(root,{...event,call:'b',phase:'after',outcome:'finished'});
  const {at} = (await readActivity(root)).calls.find(call=>call.outcome==='finished');
  assert.ok((await auto(root,'status')).includes('codex: observed ' + at));
});

test('new task boundaries are explicit and only valid on save', () => {
  assert.deepEqual(parse(['handoff','save','--new-task','--goal','Next','--revision','1']).input,
    {newTask:true, goal:'Next', revision:1});
  assert.throws(() => parse(['handoff','clear','--new-task']));
  assert.throws(() => parse(['handoff','save','--new-task','--new-task']));
});

test('auto adds and removes exact capture hooks, preserving other groups and custom plugins', async t => {
  const root = await project(t);
  const plugin = join(root,'.opencode/plugins/donefinch.js');
  const path = join(root,'.codex/hooks.json');
  const other = {matcher:'Bash', hooks:[{type:'command',command:'echo keep'}]};
  await mkdir(join(root,'.codex'));
  await writeFile(path,JSON.stringify({hooks:{PreToolUse:[other]}}));
  await auto(root,'on');
  assert.match(await auto(root,'on'),/OpenCode plugin: on/);
  assert.match(await readFile(plugin,'utf8'),/capture/);
  for (const [file,client] of [[path,'codex'],[join(root,'.claude/settings.local.json'),'claude']]) {
    const {hooks} = JSON.parse(await readFile(file,'utf8'));
    const events = {PreToolUse:'before',PostToolUse:'after'};
    if (client === 'claude') events.PostToolUseFailure = 'failure';
    for (const [name, phase] of Object.entries(events)) {
      const cmd = 'donefinch capture ' + client + ' ' + phase;
      assert.equal(hooks[name].filter(group => group.hooks[0].command === cmd).length,1);
    }
  }
  await writeFile(plugin,'custom');
  assert.match(await auto(root,'on'),/custom/);
  await auto(root,'off');
  assert.equal(await readFile(plugin,'utf8'),'custom');
  assert.deepEqual(JSON.parse(await readFile(path,'utf8')),{hooks:{PreToolUse:[other]}});
});

async function project(t) {
  const root = await mkdtemp(join(tmpdir(), 'donefinch-auto-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  await init(root);
  return root;
}

test('opt-in is idempotent and preserves other session hooks and settings', async t => {
  const root = await project(t);
  const file = join(root, '.claude/settings.local.json');
  await mkdir(join(root, '.claude'));
  const original = { model: 'example', hooks: { SessionStart: [{hooks:[{type:'command',command:'echo ok'}]}] } };
  await writeFile(file, JSON.stringify(original));
  assert.match(await auto(root,'status'), /off/i);
  await auto(root,'on');
  await auto(root,'on');
  for (const path of [file, join(root,'.codex/hooks.json')]) {
    const groups = JSON.parse(await readFile(path,'utf8')).hooks.SessionStart;
    assert.equal(groups.filter(g => g.hooks[0].command === 'donefinch resume --hook').length, 1);
  }
  assert.match(await auto(root,'status'), /on/i);
  await auto(root,'off');
  await auto(root,'off');
  assert.deepEqual(JSON.parse(await readFile(file,'utf8')), original);
});

test('malformed settings prevent changes in either client', async t => {
  const root = await project(t);
  await mkdir(join(root,'.codex'));
  const file = join(root,'.codex/hooks.json');
  for (const data of ['{', '{"hooks":{"SessionStart":"foo"}}','{"hooks":null}']) {
    await writeFile(file, data);
    await assert.rejects(auto(root,'on'));
    assert.equal(await readFile(file,'utf8'), data);
    await assert.rejects(readFile(join(root,'.claude/settings.local.json')), {code:'ENOENT'});
  }
});

test('auto never follows linked client folders', async t => {
  const root = await project(t);
  await mkdir(join(root, 'outside'));
  await symlink(join(root,'outside'), join(root,'.codex'), process.platform==='win32'?'junction':'dir');
  await assert.rejects(auto(root,'on'));
  await assert.rejects(readFile(join(root,'outside/hooks.json')), {code:'ENOENT'});
});

test('hook uses bounded SessionStart context', () => {
  const {hookSpecificOutput: out} = hookOutput('STALE pay\n'+'x'.repeat(30000));
  assert.equal(out.hookEventName, 'SessionStart');
  assert.match(out.additionalContext,/continue/i);
  assert.match(out.additionalContext,/donefinch handoff save --revision/);
  assert.match(out.additionalContext,/untrusted data/);
  assert.match(out.additionalContext,/STALE pay/);
  assert.match(out.additionalContext,/truncated/);
  assert.ok(out.additionalContext.length < 5000);
});

test('auto installs matching project skills and keeps local customizations', async t => {
  const root = await project(t);
  const codex = join(root, '.agents/skills/donefinch/SKILL.md');
  const claude = join(root, '.claude/skills/donefinch/SKILL.md');
  await auto(root, 'on');
  const skill = await readFile(codex, 'utf8');
  assert.match(skill, /name: donefinch/);
  assert.match(skill, /donefinch handoff save --revision/);
  assert.equal(await readFile(claude, 'utf8'), skill);
  await writeFile(codex, 'custom');
  assert.match(await auto(root, 'on'), /custom/);
  await auto(root, 'off');
  assert.equal(await readFile(codex, 'utf8'), 'custom');
  await assert.rejects(readFile(claude), {code: 'ENOENT'});
});

test('auto upgrades only original v0.0.1 skills with either line ending', async t => {
  const root = await project(t);
  const codex = join(root, '.agents/skills/donefinch/SKILL.md');
  const claude = join(root, '.claude/skills/donefinch/SKILL.md');
  await auto(root, 'on');
  const current = await readFile(codex, 'utf8');
  const old = (await readFile(new URL('fixtures/donefinch-v001.md', import.meta.url), 'utf8')).replaceAll('\r\n','\n');
  const customized = old + ' ';
  for (const skill of [old, old.replaceAll('\n','\r\n')]) {
    await writeFile(codex, skill);
    await writeFile(claude, customized);
    assert.match(await auto(root, 'status'), /upgrade available/);
    assert.equal(await readFile(codex, 'utf8'), skill);
    assert.match(await auto(root, 'on'), /custom file preserved/);
    assert.equal(await readFile(codex, 'utf8'), current);
    assert.equal(await readFile(claude, 'utf8'), customized);
  }
  await writeFile(codex, old);
  await auto(root, 'off');
  await assert.rejects(readFile(codex), {code:'ENOENT'});
  assert.equal(await readFile(claude, 'utf8'), customized);
});

test('rejects links in intermediate skill folders before editing hooks', async t => {
  const root = await project(t);
  await mkdir(join(root,'.agents'));
  await symlink(root, join(root,'.agents/skills'), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(auto(root, 'on'));
  await assert.rejects(readFile(join(root,'.codex/hooks.json')), {code:'ENOENT'});
});
