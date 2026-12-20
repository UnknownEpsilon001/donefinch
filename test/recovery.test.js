import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const bin = fileURLToPath(new URL('../bin/donefinch.js', import.meta.url));
async function project(t) {
  const root = await mkdtemp(join(tmpdir(), 'donefinch-recovery-'));
  t.after(() => rm(root,{recursive:true,force:true}));
  function run(...args) {
    const r = spawnSync(process.execPath,[bin,...args],{cwd:root,encoding:'utf8',input:'',timeout:15000});
    assert.equal(r.status,0,r.stderr);
    return r.stdout;
  }
  run('init');
  return {root,run};
}

test('first progress save establishes an activity boundary even before the first tool', async t => {
  const {root,run} = await project(t);
  run('handoff','save','--goal','Old goal','--next','Edit');
  const {recordActivity} = await import('../src/activity.js');
  await recordActivity(root,{client:'codex',session:'a',call:'1',kind:'edit',phase:'before',paths:['old.js']});
  assert.match(run('resume','--brief'),/old\.js/);
  const path = join(root,'.donefinch/handoff.json');
  const record = JSON.parse(await readFile(path,'utf8'));
  await writeFile(path,JSON.stringify({...record,revision:2,goal:'New goal'}));
  assert.doesNotMatch(run('resume','--brief'),/old\.js/);
});

test('interrupted activity cleanup never assigns old paths to a newer goal', async t => {
  const {root,run} = await project(t);
  const {recordActivity} = await import('../src/activity.js');
  run('handoff','save','--new-task','--goal','Old goal','--next','Edit');
  await recordActivity(root,{client:'codex',session:'a',call:'1',kind:'edit',phase:'before',paths:['old.js']});
  const path = join(root,'.donefinch/handoff.json');
  const record = JSON.parse(await readFile(path,'utf8'));
  // Crash after replacing the summary but before updating the activity boundary.
  await writeFile(path,JSON.stringify({...record,revision:2,goal:'New goal'}));
  for (const report of [run('resume'),run('resume','--brief'),run('resume','--hook')]) {
    assert.match(report,/New goal/);
    assert.doesNotMatch(report,/old\.js/);
    assert.match(report,/activity incomplete/i);
  }
});

test('stranded lock exposes provisional goal, suppresses prior passes and stays intact', async t => {
  const {root, run} = await project(t);
  await writeFile(join(root,'file'),'input');
  run('set','pay','Check payment','--watch','file');
  run('check','pay','--',process.execPath,'--version');
  run('handoff','save','--goal','Fix payment','--next','Verify');
  const lock = join(root,'.donefinch','write.lock');
  await writeFile(lock,'other writer');
  for (const report of [run('resume'),run('resume','--brief'),run('resume','--hook')]) {
    assert.match(report,/Fix payment/);
    assert.match(report,/provisional/i);
    assert.match(report,/read.only.*never remove/i);
    assert.match(report,/UNKNOWN +pay/);
    assert.doesNotMatch(report,/PASSED +pay/);
  }
  assert.match(run('handoff','show'),/provisional/i);
  assert.equal(await readFile(lock,'utf8'),'other writer');
});

test('corrupt checks still allow a validated handoff but unsafe state folders do not', async t => {
  const {root,run} = await project(t);
  run('handoff','save','--goal','Fix payment','--next','Verify');
  await writeFile(join(root,'.donefinch','state.json'),'{');
  assert.match(run('resume','--brief'),/Fix payment/);
  assert.match(run('resume'),/checks unavailable/i);
  await writeFile(join(root,'.donefinch','.gitignore'),'');
  assert.throws(()=>run('resume'));
});

test('recovery includes grouped edits and unknown outcomes without claiming a pass', async t => {
  const {root,run} = await project(t);
  const {recordActivity} = await import('../src/activity.js');
  run('handoff','save','--goal','Fix expiry','--next','Check cards');
  const base = {client:'codex',session:'one'};
  for (const call of ['a','b']) {
    const edit = {...base,call,kind:'edit',paths:['cards.js']};
    await recordActivity(root,{...edit,phase:'before'});
    await recordActivity(root,{...edit,phase:'after',outcome:'finished'});
  }
  const command = {...base,call:'c',kind:'command',category:'test'};
  await recordActivity(root,{...command,phase:'before'});
  const brief = run('resume','--brief');
  assert.match(brief,/unknown/i);
  assert.match(brief,/verify the target files.*exact labels/);
  assert.equal(brief.match(/cards\.js/g)?.length,1);
  await recordActivity(root,{...command,phase:'after',outcome:'finished',exitCode:0});
  const full = run('resume');
  assert.match(full,/exit 0/i);
  assert.doesNotMatch(full,/PASSED/);
  run('handoff','clear','--revision','1');
  assert.doesNotMatch(run('resume','--brief'),/cards\.js|Fix expiry/);
});

test('an unrelated old check cannot direct a new task to the wrong receipt', async t => {
  const {root,run} = await project(t);
  await writeFile(join(root,'old.txt'),'old');
  run('set','previous','Read old receipt','--watch','old.txt');
  run('check','previous','--',process.execPath,'--version');
  run('handoff','save','--new-task','--goal','Read current receipt','--next','Inspect current.txt');
  for (const flag of ['--brief','--hook']) assert.doesNotMatch(run('resume',flag),/previous/);
  assert.match(run('resume'),/PASSED +previous/);
  run('handoff','save','--revision','1','--goal','Compare both','--next','Inspect both','--check','previous');
  assert.match(run('resume','--brief'),/PASSED +previous/);
});

test('a pending operation stays visible across progress saves and retires on an explicit new task', async t => {
  const {root,run} = await project(t);
  const {recordActivity} = await import('../src/activity.js');
  const event = {client:'opencode',session:'s',call:'write1',kind:'command',category:'build'};
  run('handoff','save','--goal','Release','--next','Verify');
  await recordActivity(root,{...event,phase:'before'});
  run('handoff','save','--revision','1','--goal','Release','--next','Check result');
  assert.match(run('resume'),/build command.*unknown/);
  run('handoff','save','--new-task','--revision','2','--goal','Unrelated','--next','Review');
  await recordActivity(root,{...event,phase:'after',outcome:'finished',exitCode:0});
  assert.doesNotMatch(run('resume'),/build command/);
});

test('an unfinished command from before completion is not reported as new work', async t => {
  const {root,run} = await project(t);
  const {recordActivity} = await import('../src/activity.js');
  run('handoff','save','--goal','Verify receipt','--next','Check output');
  await recordActivity(root,{client:'codex',session:'s',call:'job',kind:'command',phase:'before'});
  run('handoff','save','--revision','1','--goal','Verify receipt','--status','complete');
  const brief = run('resume','--brief');
  assert.match(brief,/command.*unknown/);
  assert.doesNotMatch(brief,/Activity after completion/);
});

test('brief keeps the most recent command and asks about activity after completion', async t => {
  const {root,run} = await project(t);
  const {recordActivity} = await import('../src/activity.js');
  run('handoff','save','--goal','Ready','--status','complete');
  for (let n = 1; n <= 4; n++) {
    await wait(20);
    const event = {client:'codex',session:'s',call:'run'+n,kind:'command',category:'test'};
    await recordActivity(root,{...event,phase:'before'});
    await recordActivity(root,{...event,phase:'after',outcome:'failed',exitCode:n});
  }
  const brief = run('resume','--brief');
  assert.match(brief,/Ask which task/);
  assert.match(brief,/exit 4/);
  assert.doesNotMatch(brief,/exit 1/);
  assert.match(run('resume'),/exit 1/);
});
