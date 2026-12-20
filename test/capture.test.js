import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { init } from '../src/store.js';
import { readActivity } from '../src/activity.js';
import { normalizeEvent, capture } from '../src/capture.js';

const root = process.cwd();

test('partial patches, unreadable paths and mixed commands do not silently lose activity', async t => {
  const folder = await mkdtemp(join(tmpdir(),'df partial '));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  await init(folder);
  const patch = Array.from({length:9},(_,i)=>'*** Update File: .local/qa004/file'+i).join('\n');
  const edit = normalizeEvent(folder,'codex','before',{...event,tool_name:'apply_patch',tool_input:{patch}});
  assert.equal(edit.paths.length,8);
  assert.equal(edit.partial,true);
  assert.equal(normalizeEvent(folder,'claude','before',{...event,tool_name:'Edit',
    tool_input:{file_path:'../outside'}}).partial,true);
  await capture(folder,'codex','before',Readable.from([Buffer.from(JSON.stringify({
    ...event,tool_name:'apply_patch',tool_input:{patch},
  }))]));
  assert.ok((await readActivity(folder)).warnings.length);
  assert.equal(normalizeEvent(folder,'codex','before',{...event,
    tool_input:{command:'donefinch resume --brief && npm test'}})?.kind,'command');
});

test('mixed shell operators inside quoted handoff text do not trigger self-capture', () => {
  const command = '& donefinch.cmd handoff save --done "A & B; C" --goal "Review" --status complete';
  assert.equal(normalizeEvent(root,'codex','before',{...event,tool_input:{command}}),null);
});

test('failed callbacks preserve structured nonzero exit codes', () => {
  const failed = normalizeEvent(root,'opencode','failure',{...event,tool_response:{exit_code:17}});
  assert.equal(failed.outcome,'failed');
  assert.equal(failed.exitCode,17);
});
const event = { session_id:'session', tool_use_id:'call', tool_name:'Bash',
  tool_input:{command:'node --test test.js --token CANARY'} };

test('Codex records only structured results, never shell input or output', () => {
  const before = normalizeEvent(root,'codex','before',event);
  assert.equal(before.category,'test');
  assert.doesNotMatch(JSON.stringify(before), /CANARY/);
  const after = response => normalizeEvent(root,'codex','after',{...event,tool_response:response});
  assert.equal(after({exit_code:3}).outcome,'failed');
  assert.equal(after({stdout:'Process exited with code 0'}).outcome,'unknown');
  assert.equal(after({session_id:42}).outcome,'unknown');
  assert.equal(after({exit_code:0}).exitCode,0);
  assert.equal(normalizeEvent(root,'codex','before',{...event,tool_input:{command:'donefinch.cmd resume --brief'}}),null);
});

test('extract only structured patch headers and in-project edits', () => {
  const patch = '*** Begin Patch\n*** Update File: a.js\n*** Move to: b.js\n+CANARY\n*** End Patch';
  const e = normalizeEvent(root,'codex','before',{...event,tool_name:'apply_patch',tool_input:{command:patch}});
  assert.equal(e.kind,'rename');
  assert.deepEqual(e.paths,['a.js','b.js']);
  assert.doesNotMatch(JSON.stringify(e),/CANARY/);
  const write = path => normalizeEvent(root,'claude','after',{...event, tool_name:'Write',
    tool_input:{file_path:path,content:'CANARY'},tool_response:{type:'create'}});
  assert.deepEqual(write(join(root,'foo.js')).paths,['foo.js']);
  assert.equal(write(join(root,'foo.js')).kind,'create');
  assert.deepEqual(write('../outside').paths,[]);
  assert.equal(normalizeEvent(root,'claude','failure',{...event,is_interrupt:true}).outcome,'cancelled');
  assert.equal(normalizeEvent(root,'claude','after',{...event,tool_name:'Read'}),null);
});

test('bounded stdin and silent failure for bad hooks', async () => {
  const records = [];
  const run = data => capture(root,'codex','after',Readable.from([Buffer.from(data)]),async (_,record)=>records.push(record));
  await run('{broken');
  await run('x'.repeat(1024*1024+1));
  await run(JSON.stringify(event));
  assert.deepEqual(records.map(r=>r.phase), ['gap','gap','after']);
  assert.doesNotMatch(JSON.stringify(records),/CANARY/);
});

test('standalone OpenCode plugin forwards edits and structured shell status through the installed CLI', async t => {
  const folder = await mkdtemp(join(tmpdir(),'df plugin '));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  await init(folder);
  const dir = join(folder,'.opencode','plugins');
  await mkdir(dir,{recursive:true});
  const file = join(dir,'donefinch.mjs');
  const source = await readFile(new URL('../src/opencode.js',import.meta.url),'utf8');
  await writeFile(file,source
    .replace('"__DONEFINCH_NODE__"',()=>JSON.stringify(process.execPath))
    .replace('"__DONEFINCH_CLI__"',()=>JSON.stringify(fileURLToPath(new URL('../bin/donefinch.js',import.meta.url)))));
  const {default:adapter} = await import(pathToFileURL(file));
  const hooks = {};
  await adapter.setup({tool:{hook:(name,fn)=>{hooks[name]=fn;}}});
  const edit = {sessionID:'s',id:'edit',tool:'write',input:{path:'test.js',content:'CANARY'}};
  const shell = {sessionID:'s',id:'check',tool:'shell',input:{command:'node --test test.js'}};
  await hooks['execute.before'](edit);
  await hooks['execute.after']({...edit,status:'completed'});
  await hooks['execute.before'](shell);
  assert.ok((await readActivity(folder)).calls.some(c=>c.kind==='command' && c.outcome==='attempted'));
  await hooks['execute.after']({...shell,status:'completed',result:{metadata:{exit:2}}});
  const {calls} = await readActivity(folder);
  assert.equal(calls.length,2);
  assert.ok(calls.some(c=>c.outcome==='failed' && c.exitCode===2));
  assert.ok(calls.some(c=>c.outcome==='finished' && c.paths.includes('test.js')));
  assert.doesNotMatch(JSON.stringify(calls),/CANARY/);
});
