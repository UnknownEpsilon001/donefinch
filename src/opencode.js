// Standalone OpenCode 2 server plugin. Setup supplies absolute executables.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const node = "__DONEFINCH_NODE__";
const cli = "__DONEFINCH_CLI__";
const root = fileURLToPath(new URL('../../', import.meta.url));

async function forward(event, phase) {
  if (!['write','edit','apply_patch','shell','bash','multiedit'].includes(event.tool)) return;
  try {
    const input = event.input ?? {};
    const data = JSON.stringify({
      session_id:event.sessionID, tool_use_id:event.id, tool_name:event.tool,
      tool_input:{path:input.path ?? input.filePath, command:input.command,
        patch:input.patch ?? input.patchText},
      tool_response:{exit_code:event.result?.metadata?.exit},
    });
    await new Promise(resolve => {
      const proc = spawn(node,[cli,'capture','opencode',phase],{
        cwd:root, windowsHide:true, timeout:3000, stdio:['pipe','ignore','ignore'],
      });
      proc.once('error',resolve);
      proc.once('close',resolve);
      proc.stdin?.on('error',()=>{});
      proc.stdin?.end(Buffer.byteLength(data) > 1024*1024 ? '{}' : data);
    });
  } catch { /* A capture error must not alter the host operation. */ }
}

export default {
  id:'donefinch',
  async setup(ctx) {
    await ctx.tool.hook('execute.before',e=>forward(e,'before'));
    await ctx.tool.hook('execute.after',e=>forward(e,e.status === 'error' ? 'failure' : 'after'));
  },
};
