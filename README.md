# Donefinch

**Pick up a coding task in another session and see which checks still count.**

Donefinch is a proposed local command-line tool for developers who switch between Claude Code, Codex and the terminal. It pairs each requirement with a check and the files that check depends on.

> **Pre-release** · v0.0.1 is in design. There is no installable release yet. The examples below illustrate the intended behavior.

## One changed file, one check to revisit

You tested login and payments yesterday. A teammate edited a payment fixture this morning. You open a fresh session in the same working directory and ask the agent to run `donefinch resume`.

```text
Donefinch   3 requirements

STALE     pay     Reject expired cards
                  Changed: fixtures/cards.json

UNTESTED  ui      Inspect checkout on a phone

PASSED    login   Reject expired tokens
                  Last exit 0, declared inputs unchanged

Next: Review pay and rerun its approved check.
```

The new session can start with the payment fixture. The login result stays visible, and the phone review stays open.

## Proposed workflow

Run these commands from the project root. This example assumes an existing Node.js project with a login test.

```sh
donefinch init
donefinch set login "Reject expired tokens" --watch src/login.js --watch test/login.test.js
donefinch check login -- node --test test/login.test.js
donefinch resume
```

| Command | What it does |
| --- | --- |
| `init` | Creates local state for this project. |
| `set` | Records a requirement and the files or folders it depends on. |
| `check` | Runs the command you supply and records its exit status against those inputs. |
| `resume` | Shows which results still apply, what changed and what needs attention. It never runs a test. |

## Reading a result

| Status | Meaning |
| --- | --- |
| `PASSED` | The command exited successfully and the recorded inputs still match. |
| `FAILED` | The command returned a nonzero exit code and the recorded inputs still match. |
| `STALE` | A recorded input or runtime detail changed after the check. |
| `UNKNOWN` | Donefinch could not establish a reliable result, for example after an interruption. |
| `UNTESTED` | The current requirement has no recorded check. |

A pass only covers the command you ran and the inputs you declared. Include shared configuration, fixtures and lockfiles when they affect a result. A skipped test can still produce exit code zero.

## Local by design

The first version targets Windows, macOS and Linux with Node.js. Both agents will need access to the same working directory and permission to run the CLI. You can also paste a report into a session that lacks terminal access.

The design keeps state in `.donefinch/` and excludes it from Git. It stores requirement text, relative paths, file fingerprints and check results. Raw command arguments, terminal output and chat history stay out of the record. An agent may still share the report with its provider.

## Feedback welcome

When did a coding agent last repeat work you had already finished? A useful example includes the check you ran, what changed before the next session and what you wanted the agent to do next. Please leave out credentials and private code.
