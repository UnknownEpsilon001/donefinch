export function usage(message) {
  return Object.assign(new Error(message), { exitCode: 2 });
}

/** Parse Donefinch options without interpreting the wrapped program's flags. */
export function parse(argv) {
  const [command, id, title, ...tail] = argv;
  if (!argv.length || (argv.length === 1 && ['--help', '-h'].includes(command))) {
    return { command: 'help' };
  }
  if (argv.length === 1 && command === '--version') return { command: 'version' };
  if (command === 'init' && (argv.length === 1 || (argv.length === 2 && id === '--auto'))) {
    return { command, auto: id === '--auto' };
  }
  if (command === 'resume' && (argv.length === 1 || (argv.length === 2 && id === '--hook'))) {
    return { command, hook: id === '--hook' };
  }
  if (command === 'auto' && argv.length === 2 && ['on', 'off', 'status'].includes(id)) {
    return { command, action: id };
  }
  if (command !== 'set' && command !== 'check') {
    throw usage('Invalid command or options. Run donefinch --help.');
  }
  if (!id || !/^[a-z][a-z0-9-]{0,39}$/.test(id)) {
    throw usage('Use an ID of up to 40 lowercase letters, digits or hyphens, starting with a letter.');
  }
  if (command === 'check') {
    const [program, ...args] = tail;
    if (title !== '--' || !program?.trim() || program.startsWith('-')) {
      throw usage('Use donefinch check ID "--" PROGRAM [ARG...]. Keep the quotes in PowerShell.');
    }
    if (process.platform === 'win32' && /\.(cmd|bat)[. ]*$/i.test(program)) {
      throw usage('Use a native executable such as node instead of a Windows batch file.');
    }
    return { command, id, program, args };
  }
  if (!title?.trim() || title.trim().length > 160 || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(title)) {
    throw usage('Supply a single-line requirement of 1–160 characters.');
  }
  const watch = [];
  for (let i = 0; i < tail.length; i += 2) {
    const path = tail[i + 1];
    if (tail[i] !== '--watch' || !path || path.startsWith('--')) {
      throw usage('Use --watch PATH once for each file or folder.');
    }
    watch.push(path);
  }
  return { command, id, title: title.trim(), watch };
}
