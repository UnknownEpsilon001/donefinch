import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import manifest from '../package.json' with { type: 'json' };

const tmp = mkdtempSync(join(tmpdir(), 'donefinch-pack-'));
const project = join(tmp, 'ทดลอง Project 01');
const prefix = join(tmp, 'prefix');
const win = process.platform === 'win32';
const bin = win ? prefix : join(prefix, 'bin');
const npm = (...args) => execFileSync(process.execPath, [process.env.npm_execpath, ...args,
  '--cache', join(tmp, 'cache'), '--ignore-scripts', '--no-audit', '--no-fund'], {encoding: 'utf8'});

try {
  const [pkg] = JSON.parse(npm('pack', '--json', '--pack-destination', tmp));
  assert.ok(pkg.files.some(file => file.path === 'INSTALL.md'));
  assert.ok(pkg.files.some(file => file.path === 'LICENSE'));
  for (const file of pkg.files) {
    assert.match(file.path, /^(?:bin\/donefinch\.js|src\/[a-z]+\.js|LICENSE|README\.md|INSTALL\.md|docs\/setup\.md|skills\/donefinch\/SKILL\.md|package\.json)$/);
  }
  const archive = resolve(tmp, pkg.filename);
  npm('install', '-g', '--prefix', prefix, archive, '--offline');
  mkdirSync(project);
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.toLowerCase() === 'path') delete env[key];
  env.PATH = bin + delimiter + process.env.PATH;
  // Only fixed smoke-test arguments go through the Windows npm shim.
  const cli = (...args) => execFileSync(win ? 'cmd.exe' : 'donefinch',
    win ? ['/d','/c','donefinch.cmd', ...args] : args,
    {cwd: project, encoding:'utf8', env, input:''});
  assert.equal(cli('--version').trim(), manifest.version);
  assert.match(cli('--help'), /resume/);
  cli('init', '--auto');
  const plugin = join(project, '.opencode', 'plugins', 'donefinch.js');
  assert.ok(existsSync(plugin));
  assert.match(cli('auto','status'), /capture: on/);
  const instructions = join(project, 'AGENTS.md');
  assert.match(readFileSync(instructions,'utf8'), /donefinch resume --brief/);
  writeFileSync(join(project, 'example.js'), 'process.exitCode = 0');
  cli('set','demo','Example','--watch','example.js');
  cli('check','demo','--','node','example.js');
  if (win) {
    // PowerShell consumes an unquoted -- when calling npm's .ps1 shim.
    const output = execFileSync('pwsh.exe',
      ['-NoProfile', '-NonInteractive', '-Command', 'donefinch check demo "--" node example.js'],
      {cwd: project, encoding: 'utf8', env});
    assert.match(output, /PASSED\s+demo/);
  }
  assert.match(cli('resume'), /PASSED\s+demo/);
  cli('handoff', 'save', '--revision', '0', '--goal', 'Checkout', '--next', 'Retest',
    '--file', 'example.js', '--check', 'demo');
  assert.match(cli('handoff', 'show'), /Checkout/);
  const event = {session_id:'offline',tool_use_id:'build',tool_name:'Bash',
    tool_input:{command:'npm run build -- CANARY'},tool_response:{exit_code:1}};
  for (const phase of ['before','after']) {
    const output = execFileSync(win ? 'cmd.exe' : 'donefinch',
      [...(win ? ['/d','/c','donefinch.cmd'] : []),'capture','codex',phase],
      {cwd:project,env,encoding:'utf8',input:JSON.stringify(event)});
    assert.equal(output,'');
  }
  const brief = cli('resume','--brief');
  assert.match(brief,/build command.*failed.*exit 1/);
  assert.doesNotMatch(brief,/CANARY/);
  writeFileSync(join(project, 'example.js'), 'process.exitCode = 1');
  const context = JSON.parse(cli('resume','--hook')).hookSpecificOutput.additionalContext;
  assert.match(context, /STALE\s+demo/);
  assert.match(context, /Retest/);
  assert.match(cli('resume','--brief'), /Retest/);
  cli('handoff', 'clear', '--revision', '1');
  assert.doesNotMatch(cli('resume'), /Checkout/);
  assert.match(cli('resume'), /STALE\s+demo/);
  cli('auto','off');
  assert.equal(existsSync(plugin), false);
  assert.equal(existsSync(instructions), false);
  npm('uninstall', '-g', '--prefix', prefix, 'donefinch', '--offline');
  console.log('Package contents, isolated install, CLI, session hook and removal passed.');
} finally {
  rmSync(tmp, {recursive: true, force: true});
}
