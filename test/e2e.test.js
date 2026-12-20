import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';

const cli = fileURLToPath(new URL('../bin/donefinch.js', import.meta.url));
function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'donefinch ทดลอง '));
  t.after(() => rmSync(cwd, {recursive:true, force:true}));
  const run = (...args) => {
    const result = spawnSync(process.execPath, [cli, ...args], {cwd, encoding:'utf8',
      env:{...process.env, FINCH_TEST_ONLY:'secret-env-only'}, input:'',timeout:15000});
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  const write = (file, data) => writeFileSync(join(cwd,file), data);
  run('init');
  return {cwd,run,write};
}

test('a new session reopens only affected checks and retains untested work', t => {
  const {cwd,run,write} = fixture(t);
  const git = (...args) => spawnSync('git',args,{cwd,encoding:'utf8'});
  assert.equal(git('init','-q').status,0);
  assert.equal(git('status','--porcelain','-uall').stdout,'');
  write('shared.json','{}');
  const check = id => ['check',id,'--',process.execPath,id+'.cjs','secret-argv-only'];
  for (const id of ['login','pay','search','reports']) {
    write(id+'.txt','ok');
    write(id+'.cjs',`const fs = require('node:fs');
      console.log('secret-output-only');
      require('node:assert').equal(fs.readFileSync('${id}.txt','utf8'),'ok');`);
    const shared = ['login','pay'].includes(id) ? ['--watch','shared.json'] : [];
    run('set',id,'Check '+id,'--watch',id+'.txt','--watch',id+'.cjs',...shared);
    run(...check(id));
  }
  run('set','phone','Review mobile layout');
  write('README.md','unrelated edit');
  const before = run('resume');
  assert.equal(before.match(/PASSED/g)?.length,4);
  assert.match(before,/UNTESTED\s+phone/);
  write('pay.txt','bad');
  const resume = () => JSON.parse(run('resume','--hook')).hookSpecificOutput.additionalContext;
  assert.match(resume(),/STALE\s+pay[\s\S]*pay\.txt/);
  assert.equal(resume().match(/PASSED/g)?.length,3);
  const failed = spawnSync(process.execPath,[cli,...check('pay')],{cwd});
  assert.equal(failed.status,1);
  assert.match(resume(),/FAILED\s+pay/);
  write('pay.txt','ok');
  run(...check('pay'));
  write('shared.json','{"new":true}');
  const after = resume();
  for (const id of ['login','pay']) assert.match(after,new RegExp('STALE\\s+'+id));
  assert.equal(after.match(/PASSED/g)?.length,2);
  assert.match(after,/UNTESTED\s+phone/);
  assert.doesNotMatch(readFileSync(join(cwd,'.donefinch/state.json'),'utf8'),/secret-|\.exe|\.cjs","secret/);
});

test('second process cannot write during check and changed inputs invalidate it',async t=>{
  const {cwd,run,write} = fixture(t);
  write('file','before');
  run('set','job','Check job','--watch','file');
  const child=spawn(process.execPath,[cli,'check','job','--',process.execPath,'-e',
    "const fs=require('fs');fs.writeFileSync('ready',''); const timer=setInterval(()=>{if(fs.existsSync('finish')) clearInterval(timer)},20);setTimeout(()=>process.exit(4),10000).unref()"],{cwd});
  const result=once(child,'close');
  for(let i=0;i<250&&!existsSync(join(cwd,'ready'));i++) await wait(20);
  assert.ok(existsSync(join(cwd,'ready')));
  const conflict=spawnSync(process.execPath,[cli,'set','other','Other'],{cwd,encoding:'utf8'});
  write('file','after');
  write('finish','');
  assert.equal((await result)[0],3);
  assert.equal(conflict.status,3);
  assert.match(conflict.stderr,/busy/);
  assert.match(run('resume'),/UNKNOWN\s+job/);
});
