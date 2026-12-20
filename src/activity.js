import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, opendir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { normalizePath } from './inputs.js';

const clients = ['codex','claude','opencode'];
const kinds = ['command','edit','create','delete','rename','unknown'];
const categories = ['test','build','other'];
const outcomes = ['attempted','finished','failed','denied','cancelled','unknown'];
const gap = 'Activity incomplete. Verify files and pending operations before continuing.';
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0,32);
const idPattern = /^[a-f0-9]{32}$/;
const eventName = /^[a-f0-9]{32}\.[a-f0-9]{32}\.\d{13}\.[puf]\.json$/;
const sensitive = /(?:^|\/)(?:\.env(?:[./]|$)|\.ssh|\.aws|\.gnupg|\.npmrc|\.netrc|\.kube|\.config|id_rsa|id_ed25519)|credentials?|password|secret|api[_-]?key|token|(?:sk-|gh[pousr]_|github_pat_|AKIA)[\w-]{16,}|\.(?:key|pem|p12|pfx|keystore)$|[\p{Bidi_Control}]/iu;

async function info(path) {
  try { return await lstat(path); }
  catch (err) { if (err.code !== 'ENOENT') throw err; }
}

async function localFile(path,limit) {
  const stat = await info(path);
  if (!stat) return null;
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > limit) throw new Error('Unsafe activity file.');
  const data = await readFile(path);
  if (data.length > limit) throw new Error('Oversized activity file.');
  return new TextDecoder('utf-8',{fatal:true}).decode(data);
}

// Never depend on the long-running check writer lock.
async function directory(root,create) {
  const state = join(root,'.donefinch');
  if (!(await info(state))?.isDirectory() || !(await info(join(state,'state.json')))?.isFile()
    || await localFile(join(state,'.gitignore'),2) !== '*\n') throw new Error('Expected initialized project.');
  const dir = join(state,'activity');
  if (create) {
    try { await mkdir(dir,{mode:0o700}); }
    catch (err) { if (err.code !== 'EEXIST') throw err; }
  }
  const stat = await info(dir);
  if (!stat) return null;
  if (!stat.isDirectory()) throw new Error('Unsafe activity directory.');
  return dir;
}

async function publish(dir,name,data) {
  const tmp = join(dir,randomUUID()+'.tmp');
  try {
    await writeFile(tmp,JSON.stringify(data),{flag:'wx',mode:0o600});
    try { await rename(tmp,join(dir,name)); }
    catch (err) {
      // Concurrent duplicate callback already published the immutable record.
      if (name==='boundary.json' || !['EPERM','EEXIST','EACCES'].includes(err.code)
        || !(await info(join(dir,name)))?.isFile()) throw err;
    }
  } finally { await unlink(tmp).catch(()=>{}); }
}

async function pathsFor(root, paths) {
  const safe = [];
  for (const value of paths.slice(0,8)) {
    if (typeof value !== 'string' || value.length>220 || sensitive.test(value)) continue;
    try {
      const path = normalizePath(value);
      if (sensitive.test(path) || path.split('/').length>16) continue;
      let current = root;
      for (const part of path.split('/')) {
        current = join(current,part);
        const stat = await info(current);
        if (!stat) break; // Creation or deletion.
        if (stat.isSymbolicLink() || (!stat.isDirectory() && (!stat.isFile() || stat.nlink!==1))) throw new Error();
      }
      if (!safe.includes(path) && Buffer.byteLength(JSON.stringify([...safe,path]))<=500) safe.push(path);
    } catch { /* Untrusted path. */ }
  }
  return safe;
}

async function metadata(dir) {
  const text = await localFile(join(dir,'boundary.json'),8192);
  if (text===null) return {revision:0,retired:[],generation:0};
  const value = JSON.parse(text);
  if (!Number.isSafeInteger(value.revision) || value.revision<0 || !Array.isArray(value.retired)
    || value.retired.length>128 || value.retired.some(id=>typeof id!=='string'||!idPattern.test(id)))
    throw new Error('Invalid activity boundary.');
  if (!Number.isSafeInteger(value.generation) || value.generation<0) throw new Error('Invalid generation.');
  return {revision:value.revision,retired:value.retired,generation:value.generation};
}

async function scan(dir) {
  const entries = [];
  let incomplete = false;
  let count = 0;
  for await (const file of await opendir(dir)) {
    if (++count>160) { incomplete=true; break; }
    if (eventName.test(file.name)) entries.push(file.name);
    else if (file.name!=='boundary.json' && !file.name.endsWith('.tmp')) incomplete=true;
  }
  return {entries,incomplete};
}

async function readEvents(root,dir,names) {
  const events = await Promise.all(names.map(async name=>{
    try {
      const text = await localFile(join(dir,name),900);
      if (text===null) return;
      const event = JSON.parse(text);
      const {schema,id,client,phase,kind,category,outcome,paths,exitCode,at,partial} = event;
      if (schema!==1 || id!==name.slice(0,32) || !clients.includes(client) || !kinds.includes(kind)
        || !categories.includes(category) || !outcomes.includes(outcome) || !['before','after'].includes(phase)
        || !Array.isArray(paths) || paths.length>8 || typeof at!=='string' || new Date(at).toISOString()!==at
        || (exitCode!==undefined && !Number.isSafeInteger(exitCode))) return;
      const safe = await pathsFor(root,paths);
      return {name,id,phase,at,kind,client,category,outcome,paths:safe,exitCode,partial:!!partial||safe.length!==paths.length};
    } catch { return; }
  }));
  return events.filter(Boolean);
}

function grouped(events) {
  const groups = new Map();
  for (const event of events) {
    if (!groups.has(event.id)) groups.set(event.id,[]);
    groups.get(event.id).push(event);
  }
  return [...groups.values()].map(records=>{
    const finishes = records.filter(e=>e.phase==='after');
    const last = finishes[0] ?? records[0];
    const {client,kind,category,at} = last;
    const conflict = finishes.some(e=>e.outcome!==last.outcome || e.exitCode!==last.exitCode);
    const orphan = finishes.length>0 && finishes.length===records.length;
    const outcome = conflict || orphan ? 'unknown' : last.outcome;
    const paths = [...new Set(records.flatMap(e=>e.paths))].slice(0,8);
    const call = {client,kind,category,at,paths,outcome};
    if (!conflict && !orphan && last.exitCode!==undefined) call.exitCode=last.exitCode;
    return {records,call,pending:!finishes.length || outcome==='unknown',conflict:conflict || orphan};
  }).sort((a,b)=>Number(b.pending)-Number(a.pending) || b.call.at.localeCompare(a.call.at));
}

// Prune from a bounded filename index. No file contents or path lookups on the hot path.
function excessEvents(entries) {
  const groups = new Map();
  for (const name of entries) {
    const [id,,time] = name.split('.');
    if (!groups.has(id)) groups.set(id,{names:[],at:0});
    const group = groups.get(id);
    group.at = Math.max(group.at, Number(time));
    group.names.push(name);
  }
  // Reserve half the window for recent work even if earlier calls never finished.
  const recent = [...groups.values()].sort((a,b)=>b.at-a.at);
  const pending = group => !group.names.some(name=>name.endsWith('.f.json'));
  const ordered = recent.slice(0,16).concat(
    recent.slice(16).sort((a,b)=>Number(pending(b))-Number(pending(a))));
  // Drop a conflicting call as a unit. Keeping just one result can imply success.
  let retained = 0;
  let count = 0;
  const excess = [];
  for (const group of ordered) {
    if (count >= 32 || retained + group.names.length > 72) excess.push(...group.names);
    else {
      retained += group.names.length;
      count++;
    }
  }
  return excess;
}

async function remove(dir,names) {
  await Promise.all(names.map(name=>unlink(join(dir,name)).catch(err=>{
    if (err.code!=='ENOENT') throw err;
  })));
}

export async function recordActivity(root,event) {
  const dir = await directory(root,true);
  const {client,session,call,kind} = event;
  const phase = event.phase==='failure' ? 'after' : event.phase;
  if (!clients.includes(client) || !kinds.includes(kind) || !['before','after'].includes(phase)
    || ![session,call].every(v=>typeof v==='string' && v.length && v.length<=4096)) {
    await publish(dir,'gap.json',true);
    return;
  }
  const id = hash([client,session,call]);
  const boundary = await metadata(dir);
  if (boundary.retired.includes(id)) return;
  const {entries} = await scan(dir);
  const orphan = phase==='after' && boundary.generation>0 && !entries.some(name=>name.startsWith(id+'.'));
  if (orphan) {
    await publish(dir,'gap.json',true);
    return;
  }
  const input = Array.isArray(event.paths) ? event.paths : [];
  const paths = await pathsFor(root,input);
  const category = categories.includes(event.category) ? event.category : 'other';
  const outcome = phase==='before' ? 'attempted' : event.phase==='failure' ? 'failed'
    : outcomes.slice(1).includes(event.outcome) ? event.outcome : 'unknown';
  const data = {schema:1,id,client,phase,kind,category,outcome,paths};
  if (phase==='after' && Number.isSafeInteger(event.exitCode)) data.exitCode=event.exitCode;
  if (event.partial || input.length!==paths.length) data.partial=true;
  const key = id+'.'+hash(data)+'.';
  if (entries.some(name=>name.startsWith(key))) return;
  const now = new Date();
  const mark = phase==='before' ? 'p' : outcome==='unknown' ? 'u' : 'f';
  const name = key+now.getTime()+'.'+mark+'.json';
  await publish(dir,name,{...data,at:now.toISOString()});
  const current = await metadata(dir);
  if (current.retired.includes(id) || current.generation!==boundary.generation) {
    await remove(dir,[name]);
    if (!current.retired.includes(id)) await publish(dir,'gap.json',true);
    return;
  }
  if (entries.length>=32) {
    const excess = excessEvents([name,...entries]);
    if (excess.length) {
      if (!(await info(join(dir,'gap.json')))) await publish(dir,'gap.json',true);
      await remove(dir,excess);
    }
  }
}

export async function readActivity(root) {
  try {
    const dir = await directory(root,false);
    if (!dir) return {calls:[],warnings:[]};
    const {entries,incomplete} = await scan(dir);
    const events = await readEvents(root,dir,entries);
    const {retired,revision} = await metadata(dir);
    const groups = grouped(events.filter(event=>!retired.includes(event.id)));
    const warn = incomplete || events.length!==entries.length || groups.length>32 ||
      events.some(e=>e.partial) || groups.some(g=>g.conflict);
    return {revision,calls:groups.slice(0,32).map(g=>g.call),warnings:warn?[gap]:[]};
  } catch { return {calls:[],warnings:[gap]}; }
}

export async function activityWatermark(root) {
  const dir = await directory(root,false);
  return dir ? (await scan(dir)).entries : [];
}

// Called inside the existing handoff writer, independent of capture callbacks.
export async function checkpointActivity(root,revision,{watermark,clear,complete,newTask}={}) {
  const dir = await directory(root,true);
  const old = await metadata(dir);
  if (old.revision && old.revision !== revision - 1) newTask = true;
  const {entries} = await scan(dir);
  const acknowledged = new Set(watermark ?? entries);
  const events = await readEvents(root,dir,entries);
  // Retire whole calls seen at the boundary, including any late results.
  // A call begun after the watermark belongs to the next session.
  const ids = clear || newTask ? [...acknowledged].map(name=>name.slice(0,32)) : grouped(events)
    .filter(g=>(!g.pending || (complete && g.call.outcome==='unknown')) &&
      g.records.every(e=>acknowledged.has(e.name)))
    .map(g=>g.records[0].id);
  const retired = [...new Set([...old.retired,...ids])].slice(-128);
  const generation = clear || newTask ? revision : old.generation;
  await publish(dir,'boundary.json',{revision,retired,generation});
  await remove(dir,entries.filter(name=>ids.includes(name.slice(0,32))));
  if (clear || complete || newTask) await remove(dir,['gap.json']);
}
