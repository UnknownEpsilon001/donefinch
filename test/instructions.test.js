import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, linkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../bin/donefinch.js', import.meta.url));
function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'df profile '));
  t.after(() => rmSync(home, {recursive:true, force:true}));
  const cwd = join(home, 'project');
  mkdirSync(cwd);
  const env = {...process.env, HOME:home, USERPROFILE:home, CODEX_HOME:join(home,'codex'),
    CLAUDE_CONFIG_DIR:join(home,'claude'), XDG_CONFIG_HOME:join(home,'xdg')};
  delete env.OPENCODE_CONFIG_DIR;
  const run = (...args) => {
    const r = spawnSync(process.execPath, [cli,...args], {cwd, env, encoding:'utf8', input:'', timeout:15000});
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  return {run, home, cwd, file:join(cwd,'AGENTS.md')};
}

test('legacy upgrade only replaces text within the managed block', t => {
  const {run,file} = fixture(t);
  run('init','--auto');
  const current = readFileSync(file,'utf8');
  const previous = current.replace(/ For new coding work,.*Omit secrets\./,
    ' Save the goal, constraints, progress and next step early, at milestones and before stopping, even for small pending tasks. Respect write restrictions. Omit secrets.');
  assert.notEqual(previous,current);
  const original = previous.split('\n')[1]+'\n';
  writeFileSync(file,original+previous);
  run('auto','on');
  assert.equal(readFileSync(file,'utf8'),original+current);
  run('auto','off');
  assert.equal(readFileSync(file,'utf8'),original);
});

test('near-limit instructions stay removable and preserve the original bytes', t => {
  const {run,file} = fixture(t);
  run('init','--auto');
  const block = readFileSync(file,'utf8');
  const original = 'é'.repeat(512*1024);
  writeFileSync(file,original);
  run('auto','on');
  assert.ok(readFileSync(file,'utf8') === original);
  writeFileSync(file,block+original);
  run('auto','off');
  assert.ok(readFileSync(file,'utf8') === original);
});

test('automatic fallback preserves user instructions and removes only managed text', t => {
  const {run,file} = fixture(t);
  const original = '\uFEFF# Rules\r\nKeep this.  ';
  writeFileSync(file, original);
  run('init','--auto');
  const content = readFileSync(file,'utf8');
  assert.ok(content.startsWith(original));
  assert.match(content,/donefinch resume --brief/);
  run('auto','on');
  assert.equal(readFileSync(file,'utf8'), content);
  assert.match(run('auto','status'),/AGENTS.md.*on/);
  writeFileSync(file,content+'\r\nLater user edits');
  run('auto','off');
  assert.equal(readFileSync(file,'utf8'), original+'\r\nLater user edits');
});

test('automatic fallback handles new files, modified blocks and links safely', t => {
  const {run,file,cwd} = fixture(t);
  run('init','--auto');
  assert.ok(existsSync(file));
  run('auto','off');
  assert.ok(!existsSync(file));
  run('auto','on');
  const custom = readFileSync(file,'utf8').replace('continue','custom');
  writeFileSync(file,custom);
  run('auto','off');
  run('auto','on');
  assert.equal(readFileSync(file,'utf8'),custom);
  linkSync(file,join(cwd,'linked'));
  assert.match(run('auto','status'),/linked|preserved/i);
});

test('global mode uses only the three temporary profiles and leaves projects untouched', t => {
  const {run,home,file,cwd} = fixture(t);
  const targets = ['codex/AGENTS.md','claude/CLAUDE.md','xdg/opencode/AGENTS.md'].map(p=>join(home,p));
  mkdirSync(join(home,'codex'));
  writeFileSync(targets[0],'My rules\n');
  assert.match(run('global','status'),/OpenCode.*off/);
  assert.equal(existsSync(targets[1]),false);
  run('global','on');
  run('global','on');
  for (const target of targets) {
    const data = readFileSync(target,'utf8');
    assert.equal(data.match(/donefinch resume --brief/g)?.length,1);
    assert.match(data,/donefinch init/);
    assert.match(data,/handoff save/);
  }
  assert.ok(!existsSync(file) && !existsSync(join(cwd,'.donefinch')));
  run('global','off');
  assert.equal(readFileSync(targets[0],'utf8'),'My rules\n');
  assert.ok(!existsSync(targets[1]) && !existsSync(targets[2]));
});

test('global activation respects overrides and does not share state between projects', t => {
  const {run,home,cwd} = fixture(t);
  mkdirSync(join(home,'codex'));
  const path = join(home,'codex','AGENTS.override.md');
  writeFileSync(path,'Keep the override.');
  run('global','on');
  assert.match(readFileSync(path,'utf8'), /donefinch resume --brief/);
  assert.ok(!existsSync(join(home,'codex','AGENTS.md')));
  run('init');
  run('handoff','save','--goal','Only here','--next','Review');
  const other = join(home,'second-project');
  mkdirSync(other);
  for (const args of [['init'],['resume','--brief']]) {
    const result = spawnSync(process.execPath, [cli,...args], {cwd:other,encoding:'utf8'});
    assert.equal(result.status,0);
    assert.doesNotMatch(result.stdout,/Only here/);
  }
  run('global','off');
  assert.equal(readFileSync(path,'utf8'),'Keep the override.');
  assert.ok(existsSync(join(cwd,'.donefinch','handoff.json')));
  assert.match(run('resume','--brief'),/Only here/);
});

test('brief resume asks when empty, keeps decisions and flags drift without verbose passing logs', t => {
  const {run,cwd} = fixture(t);
  run('init');
  assert.match(run('resume','--brief'), /ask/i);
  writeFileSync(join(cwd,'file'),'a');
  run('set','case','Example','--watch','file');
  run('check','case','--',process.execPath,'--version');
  run('handoff','save','--goal','Launch','--decision','Keep UTC','--done','Patched dates','--next','Verify rollover','--file','file');
  const brief = run('resume','--brief');
  assert.match(brief,/Verify rollover/);
  assert.match(brief,/Keep UTC/);
  assert.match(brief,/Patched dates/);
  assert.doesNotMatch(brief,/Last exit/);
  assert.ok(brief.length < run('resume').length);
  writeFileSync(join(cwd,'file'),'b');
  assert.match(run('resume','--brief'),/STALE +case/);
  assert.match(run('resume','--hook'),/Changed: file/);
});
