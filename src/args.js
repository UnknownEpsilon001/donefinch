export function usage(message) {
  return Object.assign(new Error(message), { exitCode: 2 });
}

function handoff(action, flags) {
  const command = 'handoff';
  if (action === 'show' && !flags.length) return { command, action };
  if (action === 'save' && !flags.length) return { command, action, stdin: true };
  const lists = { '--done': 'done', '--decision': 'decisions', '--blocker': 'blockers',
    '--file': 'files', '--check': 'checkIds' };
  const input = {};
  for (let i = 0; i < flags.length;) {
    const key = flags[i++];
    if (action === 'save' && key === '--new-task' && !input.newTask) {
      input.newTask = true;
      continue;
    }
    const value = flags[i++];
    if (!key.startsWith('--') || !value || value.startsWith('--')) {
      throw usage('Supply one value per handoff flag.');
    }
    if (key === '--revision' && input.revision === undefined) {
      if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
        throw usage('Use a nonnegative integer revision from donefinch handoff show.');
      }
      input.revision = Number(value);
    } else if (action === 'save' && Object.hasOwn(lists, key)) {
      (input[lists[key]] ??= []).push(value);
    } else if (action === 'save' && ['--goal', '--status', '--next'].includes(key)
      && !Object.hasOwn(input, key.slice(2))) {
      input[key.slice(2)] = value;
    } else throw usage('Unknown or duplicate handoff flag. Run donefinch --help.');
  }
  if (action === 'save' || (action === 'clear' && input.revision !== undefined)) {
    return { command, action, input };
  }
  throw usage('Use donefinch handoff show, save or clear --revision N.');
}

/** Parse Donefinch options without interpreting the wrapped program's flags. */
export function parse(argv) {
  const [command, id, title, ...tail] = argv;
  if (!argv.length || (argv.length === 1 && ['--help', '-h'].includes(command))) {
    return { command: 'help' };
  }
  if (argv.length === 1 && command === '--version') return { command: 'version' };
  if (command === 'handoff') return handoff(id, argv.slice(2));
  if (command === 'global' && argv.length === 2 && ['on', 'off', 'status'].includes(id)) {
    return { command, action: id };
  }
  if (command === 'resume' && argv.length === 2 && id === '--brief') return { command, brief: true };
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
