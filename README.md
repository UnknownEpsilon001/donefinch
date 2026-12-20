# Donefinch

**See what still needs testing when you open a new Codex session.** Donefinch remembers which files each check covered. If a payment fixture changes overnight, you'll know to rerun the payment test while leaving the login result alone.

## Install with your AI agent

Open **the project you want to track** in Codex, Claude Code or another coding agent with terminal access. Copy this whole prompt into the chat.

```text
Install Donefinch for me in the current project. Read and follow
https://github.com/UnknownEpsilon001/donefinch/blob/main/INSTALL.md
If the page is private, use authenticated GitHub access or run
gh api repos/UnknownEpsilon001/donefinch/contents/INSTALL.md -H "Accept: application/vnd.github.raw+json"
Install the CLI if needed, enable auto mode and the bundled skill, and verify both.
Preserve my existing work. Leave login and hook approval to me.
```

Your agent needs access to this private repository. After setup, review the project's **SessionStart** command `donefinch resume --hook` in `/hooks` and open a fresh session. [Check that it worked](docs/setup.md#verify-auto-mode).

Prefer the terminal? [Install with one command](#1-install-once). Already set up? [Try a task](#3-ask-codex-to-track-a-task).

## What the next session sees

```text
STALE     pay     Reject expired cards
                  Changed: fixtures/cards.json
UNTESTED  ui      Inspect checkout on a phone
PASSED    login   Reject expired tokens
```

*Example report, shortened.* Use Donefinch with Codex alone, Claude Code, or just a terminal. Donefinch needs no account, API key or subscription.

## 1. Install once

Already installed with the bundled skill? [Skip to setup](#2-enable-auto-mode). If you used the earlier ZIP preview, run the install command once to get the skill.

With [Node.js](https://nodejs.org/en/download) 22.13+, npm and [Git](https://git-scm.com/downloads) installed, run this from any folder on Windows, macOS or Linux.

```sh
npm install -g "git+https://github.com/UnknownEpsilon001/donefinch.git"
```

Git needs access to this private repository. Sign in to GitHub if prompted. In Windows PowerShell, use `npm.cmd` if scripts are blocked. Run `donefinch --version` to check the install. Expect `0.0.1`.

[Private repo access, offline installation and PATH help](docs/setup.md#installation-help)

## 2. Enable auto mode

Open a terminal **in the project you want to work on**. Run this once per project.

```sh
donefinch init --auto
```

In PowerShell, use `donefinch.cmd` in place of `donefinch` if scripts are blocked. Auto mode adds a startup command and the Donefinch skill for both clients in this project. Only the client you use needs to be installed.

1. Start `codex` in that same folder. Review the project trust prompt.
2. Inside Codex, type `/hooks`. Review the **SessionStart** entry for `donefinch resume --hook`. Approve it only if you trust this project.
3. Start a **fresh Codex session** in the same folder. From now on, supported sessions can load the report without you typing `donefinch resume`.

[Claude Code setup and hook troubleshooting](docs/setup.md#agent-setup) · [Use the terminal without hooks](#terminal-only-demo)

## 3. Ask Codex to track a task

The bundled [Donefinch skill](skills/donefinch/SKILL.md) teaches the agent how to select inputs, record checks and explain stale results. Type `$donefinch` in Codex to request it explicitly, or ask in plain language. Try this in a project that has tests. Replace “login” with a feature in your project.

> Run the login test through Donefinch. Track it as login, watch the source and test files, and tell me what passed. Don't change the code.

In your next Codex session, try this question.

> What needs rechecking? Use the Donefinch startup report without running any commands.

Auto mode **loads** recorded results. Your agent needs permission to run checks. Donefinch only records commands wrapped with `donefinch check`. You can [verify auto mode with a sample task](docs/setup.md#verify-auto-mode) even in an empty project.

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
| `donefinch resume` | Read the last results and compare the declared inputs. |
| `donefinch --help` | Show syntax and examples. |

Use a separate ID for each check. Changing a title or watch list resets its result. Include shared configuration, fixtures and lockfiles when they matter.

## How to read the report

| Status | Meaning |
| --- | --- |
| **PASSED** | The command exited zero and the recorded inputs still match. |
| **FAILED** | The command failed and its recorded inputs still match. |
| **STALE** | A file changed, appeared or disappeared, or the project path, OS, architecture or Node version changed. |
| **UNKNOWN** | Donefinch couldn't verify a result, for example after interruption or an unreadable input. |
| **UNTESTED** | This definition has no recorded check. |

A passing command can skip tests. Donefinch cannot see undeclared dependencies, databases or external services. Check those separately.

## Privacy and limits

Donefinch uses Node built-ins and stores local state in `.donefinch/` with its own Git ignore file. State includes task titles, relative paths, file digests, runtime details and results. It omits command arguments, terminal output, environment variables and chat history. Avoid sensitive titles and filenames. Your agent can send the report to its provider.

Auto mode edits `.claude/settings.local.json` and `.codex/hooks.json` in the current root. It copies the skill to `.agents/skills/donefinch/` and `.claude/skills/donefinch/`. Review Git status before sharing project configuration. No account or background service is required by Donefinch. Separate checkouts have separate state.

## Turn it off

Run `donefinch auto off` in each enabled project. Your recorded checks stay in place. [Uninstall or reset](docs/setup.md#turn-off-or-uninstall)

## Development

Run `npm test` for automated tests and `npm run smoke` for an isolated package install, command check and removal. The [test workflow](.github/workflows/test.yml) covers Windows, macOS and Ubuntu with Node 22, 24 and 26.
