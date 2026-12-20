# Donefinch

[![CLI tests](https://github.com/UnknownEpsilon001/donefinch/actions/workflows/test.yml/badge.svg)](https://github.com/UnknownEpsilon001/donefinch/actions/workflows/test.yml)

**Open a new coding session and type `continue`.** Donefinch gives Codex or Claude Code a short summary of where you stopped and shows which tests need another run.

Suppose you fixed checkout yesterday. Today, you open the same project in a fresh session.

> **You** — continue
>
> **Agent** — The expiry check is in place. Cards should stay valid through the last day of the month. I'll add that boundary test and rerun the payment check because its fixture changed.

Donefinch combines two kinds of information.

- **A handoff** your agent writes as it works. It records the goal, progress, decisions, blockers and next step.
- **A check report** the CLI builds from commands run through Donefinch. It compares the files you tracked with the ones from the last run.

```text
STALE     pay  Reject expired cards
          Changed: fixtures/cards.json
UNTESTED  ui  Inspect checkout on a phone
PASSED    login  Reject expired tokens
```

Auto mode loads the latest saved handoff and check report at startup. It can't recover a conversation from before setup or work the agent never saved. It never runs tests just because you opened a session.

**v0.0.2 preview** · Automatic saving depends on the agent. Check `donefinch handoff show` before closing an important session. [Upgrade from v0.0.1](docs/setup.md#upgrade-from-v001) · [OpenCode setup](docs/setup.md#opencode)

[Install with your AI agent](#install-with-your-ai-agent) · [Install manually](#install-manually) · [Try the demo](#terminal-only-demo) · [Troubleshooting](docs/setup.md)

## Install with your AI agent

Open the project you want to track in Codex or Claude Code and paste this prompt.

```text
Install Donefinch in this project. Read and follow
https://raw.githubusercontent.com/UnknownEpsilon001/donefinch/main/INSTALL.md
Enable auto mode and the bundled skill, then verify the setup.
Preserve my work and leave project trust and hook approval to me.
```

Review the [agent install guide](INSTALL.md) to see what changes. Once setup finishes, [review the hook and try a task](#use-it-with-codex-or-claude-code).

## Install manually

You'll need [Node.js](https://nodejs.org/en/download) 22.13+ and npm on Windows, macOS or Linux. Install once from GitHub.

```sh
npm install -g https://codeload.github.com/UnknownEpsilon001/donefinch/tar.gz/refs/heads/main
```

For a private repository, use the [authenticated Git command](docs/setup.md#upgrade-from-v001).

For automatic handoffs, run this once in the root of each project you want to track.

```sh
donefinch init --auto
```

PowerShell blocking scripts? Use `npm.cmd` and `donefinch.cmd`. For terminal use without hooks, [skip straight to the demo](#terminal-only-demo) after installing.

## Use it with Codex or Claude Code

1. Open your client in the project root. In `/hooks`, review the **SessionStart** command `donefinch resume --hook`. Approve it only if you trust the project and command.
2. Start a fresh session. Ask for a task with a clear stopping point. For example, in a project with a login test, try this.

   > Add one missing login test. Leave the implementation alone. Wait until our next session to run the test.

3. Check `donefinch handoff show` in a terminal if you want to see what was saved. Open a **new session in the same project root** and type just one word.

   ```text
   continue
   ```

The agent should check the current files and run the pending test if allowed. If there is no saved task, tell it what to work on. Each project folder keeps one current handoff. A new goal can replace it.

The [bundled skill](skills/donefinch/SKILL.md) guides the agent through recording a check. You can request it explicitly with `$donefinch` in Codex or `/donefinch` in Claude Code. [Verify auto mode in an empty folder](docs/setup.md#verify-auto-mode).

## Terminal-only demo

No agent or existing test suite required. Open an **empty practice folder** and paste these commands. The first line creates a sample file.

```sh
node -e "require('node:fs').writeFileSync('sample.txt', 'ok', {flag:'wx'})"
donefinch init
donefinch set sample "Check sample text" --watch sample.txt
donefinch check sample "--" node -e "require('node:assert/strict').equal(require('node:fs').readFileSync('sample.txt','utf8'),'ok')"
donefinch resume
```

Expect **PASSED**. Edit `sample.txt`, save it and run `donefinch resume` again. Expect **STALE**. Rerun the check with the changed text to see **FAILED**. Keep the quotes around `"--"` in PowerShell.

## Command reference

| Command | Purpose |
| --- | --- |
| `donefinch init` | Initialize this directory. Repeat safely without clearing work. |
| `donefinch init --auto` | Initialize and configure both agents for session startup. |
| `donefinch auto status` | Show which project hooks are configured. Client approval is separate. |
| `donefinch auto on` / `donefinch auto off` | Add or remove Donefinch hooks and matching skills. |
| `donefinch set ID "Title" --watch PATH` | Add a requirement. Repeat the flag for more files or small directories. Omit all watches to plan untested work. |
| `donefinch check ID "--" PROGRAM ARGS` | Run an authorized executable and save the result for that ID. Keep the quotes in PowerShell. |
| `donefinch handoff show` | Read the current handoff and revision. |
| `donefinch handoff save --revision N --goal "Goal" --next "Step"` | Replace the handoff using the revision from `show`. [Examples](docs/setup.md#handoffs) |
| `donefinch handoff clear --revision N` | Forget the handoff and keep recorded checks. |
| `donefinch resume` | Read the current handoff and compare the declared inputs. |
| `donefinch --help` | Show syntax and examples. |

Each ID keeps only its latest result. Use a separate ID for each check. Changing a title or watch list resets its result. Include shared configuration, fixtures and lockfiles when they matter.

## How to read the report

| Status | Meaning |
| --- | --- |
| **PASSED** | The command exited zero and the recorded inputs still match. |
| **FAILED** | The command failed and its recorded inputs still match. |
| **STALE** | A watched file changed, appeared or disappeared, or the project path, OS, architecture or Node version changed. |
| **UNKNOWN** | Donefinch couldn't verify a result, for example after interruption or an unreadable input. |
| **UNTESTED** | This definition has no recorded check. |

A passing command can skip tests. Donefinch cannot see undeclared dependencies, databases or external services. Check those separately.

## Privacy and limits

Donefinch uses Node built-ins and stores local state in `.donefinch/` with its own Git ignore file. State includes the handoff summary, task titles, relative paths, file digests, runtime details and results. It omits command arguments, terminal output, environment variables and chat history. Keep secrets out of summaries, titles and filenames. Your agent can send the report to its provider.

Auto mode edits `.claude/settings.local.json` and `.codex/hooks.json` in the current root. It copies the skill to `.agents/skills/donefinch/` and `.claude/skills/donefinch/`. Review Git status before sharing project configuration. No account or background service is required by Donefinch. Separate checkouts have separate state.

## Turn it off

Run `donefinch auto off` in each enabled project. Your handoff and recorded checks stay in place. [Uninstall or reset](docs/setup.md#turn-off-or-uninstall)

## Development

Run `npm test` for automated tests and `npm run smoke` for an isolated package install, command check and removal. The [test workflow](.github/workflows/test.yml) covers Windows, macOS and Ubuntu with Node 22, 24 and 26.

## Support Donefinch

If Donefinch saved you a test run, [buy me a coffee on Ko-fi](https://ko-fi.com/unknownaimo).

## License

[MIT](LICENSE) © 2026 UnknownEpsilon001
