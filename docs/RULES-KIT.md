# Project rules kit

A ready set of rules for building software with AI sessions: how to develop, write code, approve code and screens, check screens, deploy, and divide work between one head session and its officers.

The setup instructions below document the original kit. For this project use [the current facts](../PROJECT.md) and [local startup guide](../README.md).

## How to start
1. Copy everything in this folder into the new project's main folder. If the project already has a `README.md`, `AGENTS.md` or `CLAUDE.md`, merge them by hand instead of replacing them.
2. Fill in [PROJECT.md](PROJECT.md). It is the only file that **must** change.
3. Delete any rule that doesn't fit, for example the database rules in a project with no database.
4. On GitHub, protect the main branch: require a pull request and passing checks. Do this on day one, so the rules are enforced and not only written.
5. Open a session in the project and say: "Read AGENTS.md and PROJECT.md. Tell me what is missing before we start."

## What is inside
| File | What it covers |
|---|---|
| [PROJECT.md](PROJECT.md) | This project's facts: people, commands, addresses |
| [AGENTS.md](AGENTS.md) | The short rules every AI session reads first |
| [CLAUDE.md](CLAUDE.md) | Points Claude to `AGENTS.md` |
| [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) | The way we develop |
| [docs/CODE-STYLE.md](docs/CODE-STYLE.md) | The way we write code |
| [docs/CODE-APPROVAL.md](docs/CODE-APPROVAL.md) | Who approves code, and how the app decides who may do what |
| [docs/SCREEN-APPROVAL.md](docs/SCREEN-APPROVAL.md) | What a screen must pass |
| [docs/SCREEN-CHECKS.md](docs/SCREEN-CHECKS.md) | Checks by hand and automatic checks |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Deploy rules and undo |
| [docs/SESSIONS-AND-OFFICERS.md](docs/SESSIONS-AND-OFFICERS.md) | Head session, officers and task threads |
| `templates/` | Briefs to paste when you open a head, officer or task session, plus a roster and a handoff file |
| `handoffs/` | One file per job, so any session can continue it |

## What is not inside
These are rules, not tools. The kit has no release script, automatic checks or lock. Until the project has its own, follow the by-hand steps in `docs/DEPLOYMENT.md`.
