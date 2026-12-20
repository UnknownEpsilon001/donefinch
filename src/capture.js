import { randomUUID } from 'node:crypto';
import { isAbsolute, relative } from 'node:path';
import { normalizePath } from './inputs.js';

function gap(client) {
  return {client, phase:'gap', kind:'unknown', session:'unknown', call:randomUUID()};
}

function commandKind(command) {
  if (/^\s*(?:npm\s+(?:run\s+)?test|node\s+--test|pytest|cargo\s+test|go\s+test)\b/i.test(command)) return 'test';
  if (/^\s*(?:npm\s+run\s+build|cargo\s+build|go\s+build|make)\b/i.test(command)) return 'build';
  return 'other';
}

function edit(root, tool, input, response) {
  const paths = [];
  let partial = false;
  function add(value) {
    if (typeof value !== 'string' || paths.length >= 8) {
      partial = true;
      return;
    }
    try {
      paths.push(normalizePath(isAbsolute(value) ? relative(root,value) : value));
    } catch { partial = true; }
  }
  let kind = 'edit';
  if (tool === 'apply_patch') {
    const patch = input.patch ?? input.patchText ?? input.command;
    if (typeof patch !== 'string') return {kind,paths,partial:true};
    const types = new Set();
    for (const [,operation,path] of patch.matchAll(/^\*\*\* (Add File|Update File|Delete File|Move to): ([^\r\n]+)$/gm)) {
      if (paths.length >= 8) { partial = true; break; }
      add(path);
      types.add(operation);
    }
    if (types.has('Move to') && paths.length === 2) kind = 'rename';
    else if (types.size === 1 && types.has('Add File')) kind = 'create';
    else if (types.size === 1 && types.has('Delete File')) kind = 'delete';
  } else {
    add(input.file_path ?? input.path ?? input.filePath);
    if (response?.type === 'create') kind = 'create';
  }
  return {kind,paths,partial:partial || !paths.length};
}

// Only allowlisted metadata crosses the storage boundary. The activity store
// hashes correlation keys and checks filesystem safety and sensitive paths.
export function normalizeEvent(root,client,phase,data) {
  if (!['codex','claude','opencode'].includes(client) || !['before','after','failure'].includes(phase)) return null;
  const {session_id:session,tool_use_id:call,tool_input:input,tool_response:response} = data ?? {};
  if (!session || !call || !input || typeof data.tool_name !== 'string') return gap(client);
  const tool = data.tool_name.toLowerCase();
  const event = {client, session, call, phase:phase === 'failure' ? 'after' : phase};
  if (['bash','shell','exec_command'].includes(tool)) {
    const command = input.command ?? input.cmd;
    if (typeof command !== 'string') return gap(client);
    const own = /^\s*(?:&\s*)?donefinch(?:\.cmd|\.ps1)?(?=\s|$)/i.exec(command);
    if (own) {
      const args = command.slice(own[0].length).trim().replace(/"[^"]*"|'[^']*'/g,'');
      if (!/[;&|\r\n]/.test(args)) return null;
    }
    event.kind = 'command';
    event.category = commandKind(command);
  } else if (['edit','write','multiedit','apply_patch'].includes(tool)) {
    Object.assign(event,edit(root,tool,input,response));
  } else return null;

  if (phase === 'before') return event;
  if (data.is_interrupt || response?.interrupted) event.outcome = 'cancelled';
  else if (phase === 'failure' || response?.success === false || response?.isError === true) {
    event.outcome = 'failed';
    const exit = response?.exit_code ?? response?.exitCode;
    if (event.kind === 'command' && Number.isInteger(exit) && exit !== 0) event.exitCode = exit;
  }
  else if (event.kind !== 'command') event.outcome = 'finished';
  else {
    const exit = response?.exit_code ?? response?.exitCode;
    if (Number.isInteger(exit)) {
      event.exitCode = exit;
      event.outcome = exit === 0 ? 'finished' : 'failed';
    } else event.outcome = 'unknown';
  }
  return event;
}

async function readInput(stream) {
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size <= 1024*1024) chunks.push(chunk);
  }
  if (size > 1024*1024) return null;
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
}

export async function capture(root,client,phase,stream=process.stdin,record) {
  try {
    if (stream.isTTY) return;
    const data = await readInput(stream).catch(()=>null);
    const event = normalizeEvent(root,client,phase,data);
    if (event) await (record ?? (await import('./activity.js')).recordActivity)(root,event);
  } catch { /* Return neutral success even if the host denies storage. */ }
}
