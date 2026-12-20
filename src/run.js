import { spawn } from 'node:child_process';

/** Run one user-supplied executable. Never send its argv or output to storage. */
export function execute(program, args, root) {
  return new Promise(resolve => {
    let child;
    try {
      child = spawn(program, args, { cwd: root, stdio: 'inherit', shell: false });
    } catch {
      resolve({ kind: 'spawn-error' });
      return;
    }

    let interrupted = false;
    let failed = false;
    function stop(signal) {
      interrupted = true;
      if (child.pid && child.exitCode === null) {
        try {
          child.kill(signal);
        } catch {
          // Wait for close even when the child raced with a termination request.
        }
      }
    }
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
    child.on('error', () => { failed = true; });
    child.once('close', (code, signal) => {
      process.off('SIGINT', stop);
      process.off('SIGTERM', stop);
      if (interrupted || signal) resolve({ kind: 'interrupted' });
      else if (failed || !Number.isInteger(code) || code < 0) resolve({ kind: 'spawn-error' });
      else resolve({ kind: 'exit', code });
    });
  });
}
