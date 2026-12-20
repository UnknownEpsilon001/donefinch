# Install Donefinch for the user

Use this guide when the user asks you to install Donefinch and enable automatic session handoffs. Complete the steps you can run yourself. The user handles project trust and hook approval. Follow their permission settings and project instructions.

## 1. Identify the target

Keep the user's current project as the working directory throughout setup. Confirm its root from the open workspace and project files. If the target is ambiguous, ask which folder to use. Do not initialize the user's home directory, a temporary clone of Donefinch or a different checkout.

Use the same environment as the coding agent. Windows, WSL, development containers and remote workspaces may have separate installations. Note existing changes to agent settings. Do not stage, commit or upload the user's files.

## 2. Check the CLI

Run these commands separately. On Windows PowerShell, use `npm.cmd` and `donefinch.cmd` if script execution is restricted.

```sh
node --version
npm --version
donefinch --version
donefinch --help
```

Use Node.js 22.13 or newer. If Donefinch already works and its help lists `--new-task` and `resume --brief`, skip the install. If an older Donefinch build lacks these commands, update it using step 3. Stop if a different program owns the command. A missing Donefinch command on a new machine is expected.

## 3. Install or update once

Install directly from GitHub using the user's npm configuration.

```sh
npm install -g https://codeload.github.com/UnknownEpsilon001/donefinch/tar.gz/refs/heads/main
```

Run `donefinch --version` and `donefinch --help` again. Confirm the executable is on PATH in the environment where the agent starts. Do not use the public npm name, switch to an unrelated fork, change machine policies or print credentials.

- **Private checkout.** If the archive is unavailable and the user has Git access, use `npm install -g "git+https://github.com/UnknownEpsilon001/donefinch.git"`. Never request a token in chat.
- **Download failed.** Check connectivity to codeload.github.com or use the offline archive instructions in the setup guide.
- **Missing prerequisites or permission errors.** Identify the specific missing tool or permission. Use the [installation help](docs/setup.md#installation-help) for user-owned prefixes. Do not use administrator privileges or change persistent PATH settings without permission.

## 4. Enable the requested scope

**All projects only when explicitly requested.** Run `donefinch global status`, check the paths, then run `donefinch global on` and `donefinch global status`. Global mode alone does not install tool capture. Expect managed instructions for Codex, Claude Code and OpenCode. Report skipped files. Leave project files alone unless project auto mode was also requested. Restart the client in a trusted project. Explain that the agent initializes local state on first use. Undo with `donefinch global off`. For global-only setup, finish here.

**This project by default.**

Return to the confirmed root. Run this even when the CLI was already installed. Repeating it preserves existing task records.

```sh
donefinch init --auto
```

Expect local state under `.donefinch/`, a managed `AGENTS.md` section for Codex and OpenCode, startup and tool hooks in `.codex/hooks.json` and `.claude/settings.local.json`, a local OpenCode plugin in `.opencode/plugins/donefinch.js` with machine-specific paths, and a skill at each of these paths.

- `.agents/skills/donefinch/SKILL.md` for Codex and OpenCode
- `.claude/skills/donefinch/SKILL.md` for Claude Code

Only one supported client is needed. Do not install or authenticate a second client. If the CLI reports a custom skill, leave it intact and tell the user which path needs review. If settings are malformed or protected, report the exact blocker. Do not replace settings or grant trust yourself.

## 5. Verify and hand back

```sh
donefinch auto status
donefinch handoff show
donefinch resume
donefinch resume --hook
```

Confirm the AGENTS.md fallback, both SessionStart entries, capture groups, OpenCode plugin and both skills show `on`. Check that the last command returns JSON with `hookSpecificOutput.hookEventName` equal to `SessionStart` and a nonempty `additionalContext`. An empty task list is fine. Do not add sample tasks, rerun project tests or paste private report contents into chat.

Tell the user the installed version, target folder, configuration status and any blockers. Distinguish a valid local hook response from delivery in a fresh session. For OpenCode, have the user review the plugin before reopening the project. Try `continue` after a checkpoint. For Codex and Claude Code, share this final step.

> Open your client in this folder. Review project trust and the SessionStart command `donefinch resume --hook` in `/hooks`. Review `donefinch capture codex before` and `donefinch capture codex after` too. In Claude Code the client name is `claude` and there is also a `failure` hook. Approve only commands you trust and start a fresh session. Ask “Without running tools, what did Donefinch report at startup?”

If the client does not receive the report, use the [troubleshooting steps](docs/setup.md#missing-report). To remove the integration, run `donefinch auto off` in the same project. This keeps the saved checks.
