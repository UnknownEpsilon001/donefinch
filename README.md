# Donefinch

[![CLI tests](https://github.com/UnknownEpsilon001/donefinch/actions/workflows/test.yml/badge.svg)](https://github.com/UnknownEpsilon001/donefinch/actions/workflows/test.yml)

**Which tests need another run?** Donefinch is a local command-line tool that remembers test results and flags them when files change. Read the report in your terminal or let Codex and Claude Code load it when a new session starts.

Yesterday, your payment and login tests both passed. Today, someone edited the card data. Here's the shortened report your next session sees.

```text
STALE     pay  Reject expired cards
          Changed: fixtures/cards.json
UNTESTED  ui  Inspect checkout on a phone
PASSED    login  Reject expired tokens
```

Rerun the payment test and check the mobile layout. The files you tracked for login still match the passing run.

**What gets remembered?** You or your agent choose the files for each task and run its check through Donefinch. Auto mode loads those results in the same project folder. It doesn't save conversations, capture other terminal commands or rerun tests on its own.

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

For automatic reports, run this once in the root of each project you want to track.

```sh
donefinch init --auto
```

PowerShell blocking scripts? Use `npm.cmd` and `donefinch.cmd`. For terminal use without hooks, [skip straight to the demo](#terminal-only-demo) after installing.

## Use it with Codex or Claude Code

1. Open your client in the project root. In `/hooks`, review the **SessionStart** command `donefinch resume --hook`. Approve it only if you trust the project and command.
2. Start a fresh session in the same folder. Ask your agent to track a real test. Replace “login” with a feature in your project.

   > Run the login test through Donefinch as task login. Watch the source, test files and fixtures it uses. Tell me what passed. Leave the code unchanged.

3. After editing a watched file, open another session and ask this.

   > What needs rechecking? Use the Donefinch startup report without running commands.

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
| `donefinch resume` | Read the last results and compare the declared inputs. |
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

Donefinch uses Node built-ins and stores local state in `.donefinch/` with its own Git ignore file. State includes task titles, relative paths, file digests, runtime details and results. It omits command arguments, terminal output, environment variables and chat history. Avoid sensitive titles and filenames. Your agent can send the report to its provider.

Auto mode edits `.claude/settings.local.json` and `.codex/hooks.json` in the current root. It copies the skill to `.agents/skills/donefinch/` and `.claude/skills/donefinch/`. Review Git status before sharing project configuration. No account or background service is required by Donefinch. Separate checkouts have separate state.

## Turn it off

Run `donefinch auto off` in each enabled project. Your recorded checks stay in place. [Uninstall or reset](docs/setup.md#turn-off-or-uninstall)

## Development

Run `npm test` for automated tests and `npm run smoke` for an isolated package install, command check and removal. The [test workflow](.github/workflows/test.yml) covers Windows, macOS and Ubuntu with Node 22, 24 and 26.

## Support Donefinch

If Donefinch saved you a test run, [buy me a coffee on Ko-fi](https://ko-fi.com/unknownaimo).

## License

[MIT](LICENSE) © 2026 UnknownEpsilon001
