<h1 align="center"><img src="docs/donefinch.svg" width="100%" alt="Donefinch"></h1>

<p align="center">
  <strong>Continue the same task with any coding agent that can run shell commands.</strong><br>
  Your goal, next step and test results stay in the project folder.
</p>

<p align="center">
  <a href="https://github.com/UnknownEpsilon001/donefinch/actions/workflows/test.yml"><img src="https://github.com/UnknownEpsilon001/donefinch/actions/workflows/test.yml/badge.svg" alt="CLI tests"></a>
  <a href="https://nodejs.org/en/download"><img src="https://img.shields.io/badge/Node.js-22.13%2B-43853d" alt="Node.js 22.13 or later"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-316dca" alt="MIT license"></a>
  <a href="https://ko-fi.com/unknownaimo"><img src="https://img.shields.io/badge/Donate_on_Ko--fi-FF5E5B?logo=kofi&amp;logoColor=white" alt="Donate on Ko-fi"></a>
</p>

<p align="center">
  <a href="#quick-start">Quick&nbsp;start</a> ·
  <a href="#try-a-handoff">First&nbsp;handoff</a> ·
  <a href="#recover-an-interrupted-task">Recovery</a> ·
  <a href="#terminal-only-demo">CLI&nbsp;demo</a> ·
  <a href="#command-reference">Commands</a> ·
  <a href="docs/setup.md">Help</a>
</p>

![Codex hits a usage limit after saving a handoff. In OpenCode, typing continue resumes the task and both checkout tests pass.](docs/continue.gif)

*Illustrated demo with a simulated usage limit.* Open the same folder in OpenCode and type `continue`. [How recovery works](#recover-an-interrupted-task)

## Quick start

You'll need [Node.js 22.13+](https://nodejs.org/en/download) and npm on Windows, macOS or Linux.

**With auto mode, `continue` works out of the box in Claude Code, Codex and OpenCode.** The install prompt below and `donefinch init --auto` both add the instructions for you. Once your client loads them, open a new session in the same folder and type `continue`.

For other coding agents, [use the CLI](#use-any-coding-agent).

### Install with your AI agent

Open your project in **Claude Code, Codex or OpenCode**. Review the [install guide](INSTALL.md), then paste this prompt.

```text
Install Donefinch in this project. Read and follow
https://raw.githubusercontent.com/UnknownEpsilon001/donefinch/main/INSTALL.md
Enable project auto mode and verify the AGENTS.md fallback and skill.
Preserve my work and leave project trust and hook approval to me.
```

Once your agent finishes, [review the integration](#review-the-integration).

### Install manually

For Claude Code, Codex or OpenCode, run these commands in the project folder.

```sh
# Install or update the CLI
npm install -g https://codeload.github.com/UnknownEpsilon001/donefinch/tar.gz/refs/heads/main

# Set up agent instructions and capture in this project
donefinch init --auto
```

The first command installs the CLI for your user account. The second adds instructions to `AGENTS.md`, copies the [skill](skills/donefinch/SKILL.md) and sets up [automatic capture](docs/setup.md#automatic-capture-preview) for supported tools.

### Review the integration

Review the [hooks](docs/setup.md#agent-setup) in Codex or Claude Code via `/hooks`, or the [local plugin](docs/setup.md#opencode) in OpenCode. Approve only code you trust, then restart the client.

<details>
<summary>Upgrading, enabling multiple projects or using PowerShell</summary>

**Upgrading from v0.0.3?** Repeat the install command once, then run `donefinch init --auto` in each project where you want capture. Review the hooks or plugin and restart the client. After your agent uses a tool, run `donefinch auto status` to check for a recent event. [Upgrade guide](docs/setup.md#upgrade)

- **All projects** · Use [`donefinch global on`](docs/setup.md#global-mode) for instructions across projects. Run `donefinch init --auto` in each folder where you want tool capture.
- **PowerShell blocks scripts** · Use `npm.cmd` and `donefinch.cmd`. See [installation help](docs/setup.md#installation-help) for offline setup and permissions.

</details>

### Use any coding agent

Run these commands in your project folder. Use the same environment as your agent.

```sh
# Install the CLI once
npm install -g https://codeload.github.com/UnknownEpsilon001/donefinch/tar.gz/refs/heads/main

# Set up local handoffs in this project without hooks
donefinch init
```

If you used auto mode, skip this step. Plain `donefinch init` sets up local storage only. You can always ask your agent to run `donefinch resume --brief` directly.

<details>
<summary><strong>Optional instructions for other coding agents</strong></summary>

To use `continue` as a shortcut, copy this into your agent's project instructions.

```text
Save the goal when you start and update the handoff at each milestone.
Use donefinch handoff show to get the current revision, then run
donefinch handoff save --revision N --goal "..." --next "..."
with that revision and the actual goal and next step.
Add --new-task when switching to a different goal. Leave it out when
updating the same task. Carry forward decisions that still matter.

When I say "continue", run donefinch resume --brief in the project root.
Check the saved goal against the current files before resuming.
```

</details>

### Compatible tools

| Tool | Setup |
| --- | --- |
| **Any agent with shell access** | [CLI handoffs and checks](#use-any-coding-agent) |
| **Claude Code** · **Codex** | [Built-in hooks](docs/setup.md#agent-setup) |
| **OpenCode** | [Local plugin](docs/setup.md#opencode) |
| **Terminal only** | [Try the demo](#terminal-only-demo) |

Hooks and the plugin also capture recent edits and commands. To enable them, [paste the install prompt](#install-with-your-ai-agent) or [run the setup commands](#install-manually).

## Try a handoff

1. In a project with login tests, give your agent a task with a stopping point.

   > Add a test for an expired login token. Leave the implementation alone. Save a Donefinch handoff and wait until our next session to run the test.

2. Run `donefinch resume --brief`. Check that you can see the goal and the pending test.
3. Start a new session in the **same folder**. You can switch agents. Type `continue` if the agent has the project instructions, or ask it to run `donefinch resume --brief` and pick up the task.

Your agent should check the files and run the pending test if it has permission. [Troubleshoot a missing handoff](docs/setup.md#missing-report).

## Recover an interrupted task

You hit a usage limit halfway through a checkout fix. Here’s what the next agent can see.

```console
# See where the last session left off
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

The checkout test passed before you edited `fixtures/cards.json`. The result is now **STALE**. Your next agent knows which test to rerun.

Each folder holds one current goal. You can recover the last saved handoff and any checks run through Donefinch. If your agent never saved the goal, tell the next session what you were working on.

**Automatic capture (v0.0.4 preview)** adds up to 32 recent tool calls from supported integrations. You may see file edits and command activity even if the session ended before the final save. External editors and separate terminals fall outside that history. [See what we tested](docs/setup.md#what-we-tested).

> [!IMPORTANT]
> If a command shows **outcome unknown**, check the files or running process before retrying. The command may have finished.

## Terminal-only demo

Install the CLI with the first command in [Use any coding agent](#use-any-coding-agent). Open an **empty practice folder** and paste these commands.

```sh
# Create a sample file without overwriting an existing one
node -e "require('node:fs').writeFileSync('sample.txt', 'ok', {flag:'wx'})"

# Track changes to sample.txt for this check
donefinch init
donefinch set sample "Check sample text" --watch sample.txt

# Check that the file contains exactly "ok"
donefinch check sample "--" node -e "require('node:assert/strict').equal(require('node:fs').readFileSync('sample.txt','utf8'),'ok')"

# Review the saved result without rerunning the check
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

### Resume work and save progress

| Command | Purpose |
| --- | --- |
| `donefinch resume --brief` | Inspect the short handoff and check results. |
| `donefinch resume` | Read the current handoff and compare the declared inputs. |
| `donefinch handoff show` | Read the current handoff and revision. |
| `donefinch handoff save --revision N --goal "Goal" --next "Step"` | Replace the handoff using the revision from `show`. Add `--new-task` to retire the previous task's activity when switching goals. [Examples](docs/setup.md#handoffs) |
| `donefinch handoff clear --revision N` | Forget the handoff and keep recorded checks. |

### Track and run checks

| Command | Purpose |
| --- | --- |
| `donefinch set ID "Title" --watch PATH` | Add a requirement. Repeat the flag for more files or small directories. Omit all watches to plan untested work. |
| `donefinch check ID "--" PROGRAM ARGS` | Run an authorized executable and save the result for that ID. Keep the quotes in PowerShell. |

Each ID keeps only its latest result. Use a separate ID for each check. Changing a title or watch list resets its result. Include shared configuration, fixtures and lockfiles when they matter.

### Configure Donefinch

| Command | Purpose |
| --- | --- |
| `donefinch init` | Initialize this directory. Repeat safely without clearing work. |
| `donefinch init --auto` | Add project instructions, skills and tool capture. |
| `donefinch auto status` | Inspect project integrations and recent capture activity. Client approval is separate. |
| `donefinch auto on` / `donefinch auto off` | Add or remove Donefinch hooks, plugin and matching skills. |
| `donefinch global on` / `status` / `off` | Manage user-level instructions for all projects. |
| `donefinch --help` | Show syntax and examples. |

Request the skill by name with `$donefinch` in Codex or `/donefinch` in Claude Code.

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

---

<p align="center">
  <a href="https://ko-fi.com/unknownaimo"><img src="https://img.shields.io/badge/Support_Donefinch_on_Ko--fi-18394c?style=for-the-badge&amp;logo=kofi&amp;logoColor=ffca54" alt="Support Donefinch on Ko-fi"></a>
</p>
<p align="center"><a href="LICENSE">MIT</a> © 2026 UnknownEpsilon001 · <a href="#quick-start">Back to quick start</a></p>
