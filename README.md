# Donefinch

**Continue in Claude Code or Codex without asking it to redo yesterday’s checks.**

Donefinch records which files a check covered. When you return, it compares those files with the last run and shows what needs another look.

```text
Donefinch   3 requirements
STALE     pay  Reject expired cards
          Changed: fixtures/cards.json
UNTESTED  ui  Inspect checkout on a phone
PASSED    login  Reject expired tokens
          Declared inputs unchanged
```

*Shortened example. The payment fixture changed. The login inputs stayed the same, and nobody ran the phone check.*

## Quick start

You'll need **Node.js 22.13 or newer** and npm. From your local copy of this repository, install the CLI once.

```sh
npm install --global .
donefinch --version
```

Keep the checkout in place because npm can link the install to this folder. This private preview runs from source. There is no public npm package.

**Open the root of the project you want to track** and run one command.

```sh
donefinch init --auto
```

Restart Claude Code or Codex in that same directory. Review the new session hook in `/hooks` and approve it if you trust the project. Codex also requires project trust. Then ask your agent to work as usual.

> Fix the checkout error and run the payment tests. Track the result in Donefinch.

At the next supported session start, the agent receives the report and instructions for recording checks. You can ask **“What needs rechecking?”** without typing a resume command. Auto mode loads context. Your agent still needs permission to record tasks and run checks. Donefinch does not capture tests run outside its wrapper.

[Agent setup, offline installation, Windows tips and troubleshooting](docs/setup.md)

## Try it without an agent

From this repository's root, after installing the CLI, run a real test from the included suite.

```sh
donefinch init
donefinch set inputs "Detect changed files" --watch src/inputs.js --watch test/inputs.test.js
donefinch check inputs -- node --test test/inputs.test.js
donefinch resume
```

Change a watched file and run `donefinch resume` again. The result becomes **STALE**. Run the check again when you're ready. Reading a report never starts a test.

## Command reference

| Command | Purpose |
| --- | --- |
| `donefinch init` | Initialize this directory. Repeat safely without clearing work. |
| `donefinch init --auto` | Initialize and configure both agents for session startup. |
| `donefinch auto status` | Show which project hooks are configured. Client approval is separate. |
| `donefinch auto on` / `donefinch auto off` | Add or remove Donefinch's hook in both clients. |
| `donefinch set ID "Title" --watch PATH` | Add a requirement. Repeat the flag for more files or small directories. Omit all watches to plan untested work. |
| `donefinch check ID -- PROGRAM ARGS` | Run an authorized executable and save the result for that ID. |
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

Auto mode edits `.claude/settings.local.json` and `.codex/hooks.json` in the current root. Review Git status before sharing project configuration. No account or background service is required by Donefinch. Separate checkouts have separate state.

## Development

Run `npm test` for automated tests and `npm run smoke` for an isolated package install, command check and removal. The [test workflow](.github/workflows/test.yml) covers Windows, macOS and Ubuntu with Node 22, 24 and 26.
