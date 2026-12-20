<h1 align="center">Donefinch</h1>

<p align="center">
  <strong>Pick up where you left off with any coding agent that can run shell commands.</strong><br>
  Use the CLI with your agent of choice. Claude Code, Codex and OpenCode also have built-in setup.
</p>

<p align="center">
  <a href="https://github.com/UnknownEpsilon001/donefinch/actions/workflows/test.yml"><img src="https://github.com/UnknownEpsilon001/donefinch/actions/workflows/test.yml/badge.svg" alt="CLI tests"></a>
  <a href="https://nodejs.org/en/download"><img src="https://img.shields.io/badge/Node.js-22.13%2B-43853d" alt="Node.js 22.13 or later"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-316dca" alt="MIT license"></a>
</p>

<p align="center">
  <a href="#use-any-coding-agent">Any coding agent</a> ·
  <a href="#install-with-your-ai-agent">Built-in setup</a> ·
  <a href="#install-manually">Manual setup</a> ·
  <a href="#terminal-only-demo">CLI demo</a> ·
  <a href="#command-reference">Commands</a> ·
  <a href="docs/setup.md">Troubleshooting</a>
</p>

You hit a limit halfway through a checkout fix. Open the same project folder with another agent and ask it to run `donefinch resume --brief`. It can read the last saved goal, see what to do next and check which test results still apply.

```console
$ donefinch resume --brief
Handoff revision 2 · active · 2026-12-01T09:15:00.000Z
Goal: Reject expired cards at checkout
Next: Add a test for the last day of the expiry month
STALE checkout
Decision: Cards stay valid through the end of the month
Done: Added the expiry check
checkout Changed: fixtures/cards.json
PASSED login
```

In this example, you edited a fixture after the checkout test passed. Donefinch marks the result `STALE` because you tracked that file with `--watch`. The login check still shows `PASSED`.

## Use any coding agent

Install the CLI and initialize the project in the same environment your agent uses. You'll need [Node.js 22.13+](https://nodejs.org/en/download) and npm.

```sh
npm install -g https://codeload.github.com/UnknownEpsilon001/donefinch/tar.gz/refs/heads/main
donefinch init
```

Paste this into your agent's project instructions or include it with your task.

```text
Save the goal when you start and update the handoff at each milestone.
Use donefinch handoff show to get the current revision, then run
donefinch handoff save --revision N --goal "..." --next "..."
with that revision and the actual goal and next step.

When I say "continue", run donefinch resume --brief in the project root.
Check the saved goal against the current files before resuming.
```

This setup relies on your agent running the [handoff commands](docs/setup.md#handoffs). For automatic capture of file edits and command activity, use the built-in integrations below.

## Install with your AI agent

For **Claude Code, Codex or OpenCode**, open your project and paste this prompt to enable automatic setup.

```text
Install Donefinch in this project. Read and follow
https://raw.githubusercontent.com/UnknownEpsilon001/donefinch/main/INSTALL.md
Enable project auto mode and verify the AGENTS.md fallback and skill.
Preserve my work and leave project trust and hook approval to me.
```

Review the [install guide](INSTALL.md) for the files your agent will change. Once setup finishes, [try a handoff](#try-a-handoff).

## Install manually

To configure the built-in integrations yourself, run these commands from your project root with [Node.js 22.13+](https://nodejs.org/en/download) and npm on Windows, macOS or Linux. If you installed the CLI above, run just the second command.

```sh
npm install -g https://codeload.github.com/UnknownEpsilon001/donefinch/tar.gz/refs/heads/main
donefinch init --auto
```

The first command installs the CLI for your user account. The second sets up this project. It adds instructions to `AGENTS.md`, copies the [skill](skills/donefinch/SKILL.md) and sets up [automatic capture](docs/setup.md#automatic-capture-preview) for supported tools. Upgrading? Repeat both commands.

- **All projects** · Use [`donefinch global on`](docs/setup.md#global-mode) for instructions across projects. Run `donefinch init --auto` in each folder where you want tool capture.
- **Terminal only** · Run the first command, then [try the demo](#terminal-only-demo).
- **PowerShell blocks scripts** · Use `npm.cmd` and `donefinch.cmd`. See [installation help](docs/setup.md#installation-help) for offline setup and permissions.

## Try a handoff

With the [CLI setup](#use-any-coding-agent), skip to step 1. For built-in integrations, review the capture settings first.

In Codex or Claude Code, open `/hooks` and review `donefinch resume --hook` and the [capture commands](docs/setup.md#agent-setup). In OpenCode, review the local plugin. Only trust code you recognize. Restart the client.

1. Start a fresh session in a project with login tests. Ask your agent to stop before running the new test.

   > Add a test for an expired login token. Leave the implementation alone. Wait until our next session to run the test.

2. Run `donefinch resume --brief` in your terminal. Look for the goal and the pending test.
3. Open a new session in the **same folder**, switch clients if you like, and type `continue`.

Your agent should check the current files and run the pending test if it has permission. To request the skill by name, use `$donefinch` in Codex or `/donefinch` in Claude Code.

> [!NOTE]
> **Cutoff recovery is a preview.** Each folder has one current goal. If the agent never saved it, expect a question. An interrupted command can have side effects even when its result is unknown. [Check your setup](docs/setup.md#verify-auto-mode)

## Terminal-only demo

No agent or existing test suite required. Open an **empty practice folder** and paste these commands. The first line creates a sample file.

```sh
node -e "require('node:fs').writeFileSync('sample.txt', 'ok', {flag:'wx'})"
donefinch init
donefinch set sample "Check sample text" --watch sample.txt
donefinch check sample "--" node -e "require('node:assert/strict').equal(require('node:fs').readFileSync('sample.txt','utf8'),'ok')"
donefinch resume
```

| Try this | Expect |
| --- | --- |
| Run the commands above. | **PASSED** |
| Change `ok` to `oops` in `sample.txt`, save it and run `donefinch resume`. | **STALE** |
| Run the `donefinch check` line again, then `donefinch resume`. | **FAILED** |

Keep the quotes around `"--"` in PowerShell. You can run `resume` to inspect results without running tests.

## How to read the report

| Status | Meaning |
| --- | --- |
| **PASSED** | The command exited zero and the recorded inputs still match. |
| **FAILED** | The command failed and its recorded inputs still match. |
| **STALE** | A watched file changed, appeared or disappeared, or the project path, OS, architecture or Node version changed. |
| **UNKNOWN** | Donefinch couldn't verify a result, for example after interruption or an unreadable input. |
| **UNTESTED** | This definition has no recorded check. |

A passing command can skip tests. Donefinch cannot see undeclared dependencies, databases or external services. Check those separately.

## Command reference

| Command | Purpose |
| --- | --- |
| `donefinch init` | Initialize this directory. Repeat safely without clearing work. |
| `donefinch init --auto` | Add project instructions, skills and tool capture. |
| `donefinch global on` / `status` / `off` | Manage user-level instructions for all projects. |
| `donefinch resume --brief` | Inspect the short handoff and check results. |
| `donefinch auto status` | Show which project hooks are configured. Client approval is separate. |
| `donefinch auto on` / `donefinch auto off` | Add or remove Donefinch hooks, plugin and matching skills. |
| `donefinch set ID "Title" --watch PATH` | Add a requirement. Repeat the flag for more files or small directories. Omit all watches to plan untested work. |
| `donefinch check ID "--" PROGRAM ARGS` | Run an authorized executable and save the result for that ID. Keep the quotes in PowerShell. |
| `donefinch handoff show` | Read the current handoff and revision. |
| `donefinch handoff save --revision N --goal "Goal" --next "Step"` | Replace the handoff using the revision from `show`. [Examples](docs/setup.md#handoffs) |
| `donefinch handoff clear --revision N` | Forget the handoff and keep recorded checks. |
| `donefinch resume` | Read the current handoff and compare the declared inputs. |
| `donefinch --help` | Show syntax and examples. |

Each ID keeps only its latest result. Use a separate ID for each check. Changing a title or watch list resets its result. Include shared configuration, fixtures and lockfiles when they matter.

## Privacy and limits

Donefinch stores each checkout's handoff and check results in `.donefinch/` with its own Git ignore file. You can use the CLI without an account or background service.

| Stored locally | Omitted from check records |
| --- | --- |
| Handoff text, task titles, relative paths, file digests, runtime details, recent tool metadata and results | Command arguments, terminal output, environment variables and chat history |

**Your agent may send the report to its provider.** Keep secrets out of summaries, titles and filenames.

<details>
<summary>Which project files change during setup?</summary>

Project auto mode updates `AGENTS.md`, `.claude/settings.local.json` and `.codex/hooks.json`. It copies the skill to `.agents/skills/donefinch/` and `.claude/skills/donefinch/`. It also installs a machine-specific plugin under `.opencode/plugins/`. Review Git status before sharing project configuration.

</details>

## Turn it off

Run `donefinch global off` for global setup or `donefinch auto off` in each enabled project. If you enabled both, turn off both. Your handoff and recorded checks stay in place. [Uninstall or reset](docs/setup.md#turn-off-or-uninstall)

## Development

Run `npm test` for automated tests and `npm run smoke` for an isolated package install, command check and removal. The [test workflow](.github/workflows/test.yml) covers Windows, macOS and Ubuntu with Node 22, 24 and 26.

[MIT](LICENSE) © 2026 UnknownEpsilon001 · [Support Donefinch on Ko-fi](https://ko-fi.com/unknownaimo)
