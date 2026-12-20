import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, readFile, readdir, symlink, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { init, withWriter } from '../src/store.js';
import { readActivity, recordActivity, activityWatermark, checkpointActivity } from '../src/activity.js';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(),'df activity '));
  t.after(() => rm(root,{recursive:true,force:true}));
  await init(root);
  const dir = join(root,'.donefinch','activity');
  const event = {client:'codex',session:'private-session',call:'private-call',phase:'before',kind:'command',category:'test'};
  const emit = patch => recordActivity(root,{...event,...patch});
  const contents = async () => (await Promise.all((await readdir(dir)).map(name=>readFile(join(dir,name),'utf8')))).join('');
  return {root,dir,emit,contents};
}

test('capture survives the check lock and correlates parallel tool callbacks', async t => {
  const {root,emit} = await fixture(t);
  await withWriter(root, async () => {
    await Promise.all(Array.from({length:8},(_,i)=>emit({call:String(i)})));
    const {calls} = await readActivity(root);
    assert.equal(calls.length,8);
    assert.ok(calls.every(c=>c.outcome==='attempted'));
    await Promise.all([1,1,2].map(i=>emit({call:String(i),phase:'after',outcome:'finished',exitCode:0})));
    const final = await readActivity(root);
    assert.equal(final.calls.length,8);
    assert.equal(final.calls.filter(c=>c.exitCode===0).length,2);
  });
});

test('late start cannot overwrite finish and conflicting finishes remain unknown', async t => {
  const {root,emit} = await fixture(t);
  await emit({phase:'after',outcome:'finished',exitCode:0});
  await emit({});
  assert.equal((await readActivity(root)).calls[0].outcome,'finished');
  await emit({phase:'after',outcome:'failed',exitCode:2});
  assert.equal((await readActivity(root)).calls[0].outcome,'unknown');
});

test('clear forgets paths and excludes old callbacks after a new task', async t => {
  const {root,emit,contents} = await fixture(t);
  const paths = ['private-file.js'];
  await emit({kind:'edit',paths});
  await checkpointActivity(root,1,{clear:true});
  await checkpointActivity(root,2,{newTask:true});
  await emit({phase:'after',kind:'edit',paths,outcome:'finished'});
  assert.equal((await readActivity(root)).calls.length,0);
  assert.doesNotMatch(await contents(),/private-file/);
});

test('clear keeps a newly started call while suppressing a late completion of old work', async t => {
  const {root,emit} = await fixture(t);
  await emit({call:'old',paths:['old.js']});
  const watermark = await activityWatermark(root);
  await emit({call:'new',paths:['new.js']});
  await emit({call:'old',phase:'after',outcome:'finished',paths:['old.js']});
  await checkpointActivity(root,1,{clear:true,watermark});
  assert.deepEqual((await readActivity(root)).calls.map(c=>c.paths),[['new.js']]);
});

test('conflicting callbacks stay bounded without converting an unknown into success', async t => {
  const {root,dir,emit} = await fixture(t);
  await emit({});
  for (let i=0;i<76;i++) await emit({phase:'after',outcome:'failed',exitCode:i+1});
  const {calls,warnings} = await readActivity(root);
  assert.ok(warnings.length);
  assert.ok(calls.every(c=>c.outcome==='unknown'));
  assert.ok((await readdir(dir)).length<=73);
});

test('overflow bursts do not permanently disable capture', async t => {
  const {root,dir,emit} = await fixture(t);
  await emit({call:'seed'});
  const [file] = await readdir(dir);
  const original = JSON.parse(await readFile(join(dir,file),'utf8'));
  for (let i=1;i<=72;i++) {
    const id = String(i).padStart(32,'0');
    await writeFile(join(dir,id+file.slice(32)),JSON.stringify({...original,id}));
  }
  await emit({call:'fresh',paths:['latest.js']});
  const {calls,warnings} = await readActivity(root);
  assert.ok(warnings.length);
  assert.ok(calls.some(call=>call.paths.includes('latest.js')));
  assert.equal(calls.length,32);
});

test('only acknowledged results retire at checkpoint', async t => {
  const {root,emit} = await fixture(t);
  await emit({});
  await emit({call:'finished'});
  await emit({call:'finished',phase:'after',outcome:'finished',exitCode:0});
  const watermark = await activityWatermark(root);
  await emit({call:'racing'});
  await checkpointActivity(root,1,{watermark});
  const {calls} = await readActivity(root);
  assert.equal(calls.length,2);
  assert.ok(calls.every(c=>c.outcome==='attempted'));
});

test('only safe paths and approved fields persist', async t => {
  const {root,emit,contents} = await fixture(t);
  await mkdir(join(root,'dir'));
  await symlink(join(root,'dir'),join(root,'alias'),'junction');
  await emit({kind:'edit',paths:['ok.js','.env.secret','../outside','alias/hidden','credentials.json','keys.pem'],
    stderr:'sensitive',output:'sensitive',command:'sensitive'});
  const {calls} = await readActivity(root);
  assert.deepEqual(calls[0].paths,['ok.js']);
  assert.doesNotMatch(await contents(),/private|sensitive|outside|hidden|\.env|credentials|keys/);
});

test('unresolved shell calls cannot crowd out a fresh completed edit', async t => {
  const {root,emit} = await fixture(t);
  for (let i=0;i<32;i++) await emit({call:String(i)});
  const edit = {call:'latest',kind:'edit',paths:['latest.js']};
  await emit(edit);
  await emit({...edit,phase:'after',outcome:'finished'});
  await emit({call:'next'});
  const {calls,warnings} = await readActivity(root);
  assert.equal(calls.length,32);
  assert.ok(warnings.length);
  assert.ok(calls.some(c=>c.paths.includes('latest.js') && c.outcome==='finished'));
});

test('overflow, corruption and explicit gaps flag incomplete activity', async t => {
  const {root,dir,emit,contents} = await fixture(t);
  for (let i=0;i<36;i++) await emit({call:String(i)});
  const {calls,warnings} = await readActivity(root);
  assert.equal(calls.length,32);
  assert.ok(warnings.length);
  assert.ok(Buffer.byteLength(await contents()) <= 65536);
  await checkpointActivity(root,1,{clear:true});
  await emit({phase:'gap'});
  assert.ok((await readActivity(root)).warnings.length);
  await writeFile(join(dir,'bad.json'),'{');
  assert.ok((await readActivity(root)).warnings.length);
});

test('capture refuses linked storage', async t => {
  const {root,dir,emit} = await fixture(t);
  await mkdir(join(root,'outside'));
  await symlink(join(root,'outside'),dir,'junction');
  await assert.rejects(emit({}));
  assert.deepEqual(await readdir(join(root,'outside')),[]);
});

test('orphan finishes after a clear never republish unseen paths', async t => {
  const {root,emit,contents} = await fixture(t);
  await checkpointActivity(root,1,{clear:true});
  await emit({kind:'edit',paths:['previous-task.js'],phase:'after',outcome:'finished'});
  assert.doesNotMatch(await contents(),/previous-task/);
  assert.ok((await readActivity(root)).warnings.length);
});

test('an unknown completion remains unresolved through ordinary checkpoints', async t => {
  const {root,emit} = await fixture(t);
  await emit({});
  await emit({phase:'after',outcome:'unknown'});
  await checkpointActivity(root,1,{});
  assert.equal((await readActivity(root)).calls[0].outcome,'unknown');
});
