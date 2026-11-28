# ResolveAI — Phase-Based, Human-Readable Git Commit Workflow

## Purpose

Antigravity must maintain a realistic, professional Git history throughout ResolveAI development.

**Do not create one commit per file.** Commit related files together when a meaningful feature or engineering milestone is complete. Each phase should normally produce multiple focused commits—not dozens of tiny commits and not one oversized commit at the end.

Use **npm only**. Do not use pnpm, yarn, or bun unless the project owner explicitly changes this requirement.

## 1. What a Good Commit Looks Like

A commit message should describe a meaningful piece of completed work, as a human developer would write it.

Examples:

```text
chore(db): configure MongoDB connection
feat(web): implement responsive landing page
feat(auth): add organization registration and login
feat(projects): implement project creation and management
feat(knowledge): add knowledge base management
feat(ingestion): implement document upload pipeline
feat(ai): integrate Gemini provider
feat(rag): add vector search retrieval
feat(widget): add embeddable chat widget
test(auth): add authentication integration tests
docs(api): document project endpoints
```

These are examples only. Use a message only when the work has actually been implemented. Do not claim a feature is complete if only a placeholder or scaffold exists.

Avoid vague messages such as `update files`, `changes`, `fix stuff`, `phase 1 done`, or `final commit`.

## 2. When to Commit

Create a commit after completing a coherent implementation milestone, for example:

- MongoDB connection and database configuration are implemented and verified.
- The landing page is implemented and responsive behavior is checked.
- Authentication APIs, validation, and related tests are implemented.
- Organization and project management are implemented as a coherent feature.
- A knowledge-base upload flow works end to end.
- A test suite is added for a completed feature.
- A deployment or environment configuration milestone is completed.

Do not commit every small edit, file save, or incomplete intermediate state. Do not wait until the whole phase is finished and put all changes into one giant commit.

A single commit may contain multiple related files when they collectively implement one logical feature. Keep unrelated features in separate commits.

## 3. Recommended Development Cycle

For each logical milestone:

1. Inspect the repository and current Git status.
2. Implement one coherent feature or engineering task.
3. Update relevant tests and documentation.
4. Run applicable checks.
5. Review the complete diff.
6. Stage only files belonging to that logical change.
7. Create a descriptive commit.
8. Verify the commit with `git log` and inspect the working tree.
9. Continue to the next milestone.

Example initial-foundation phase history:

```text
chore(repo): initialize npm monorepo structure
chore(config): add shared TypeScript and lint configuration
chore(db): configure MongoDB connection
feat(web): implement responsive landing page
feat(api): add Express server bootstrap and health endpoint
test(api): add health endpoint tests
docs(setup): document local development environment
```

This sequence is illustrative, not mandatory. Commit only work that belongs to the active phase and is genuinely complete.

## 4. Git Safety Rules

Before starting development, inspect:

```bash
git status --short
git branch --show-current
git log -5 --oneline
```

Requirements:

- Preserve pre-existing user changes.
- Never stage unrelated files.
- Prefer explicit paths when staging; do not blindly run `git add .` or `git add -A`.
- Review `git diff` and `git diff --cached` before committing.
- Never commit secrets, credentials, tokens, private keys, real `.env` files, caches, or build output.
- Commit a safe `.env.example` when appropriate, never real credentials.
- Do not create empty commits or commit incomplete, broken intermediate work.
- Do not amend, rebase, squash, reset, force-push, or rewrite history unless explicitly authorized.
- Do not push unless the project owner asks.
- Do not bypass Git hooks or required checks to force a commit through.
- If existing changes have unclear ownership, stop and ask before staging or committing.

## 5. Commit Message Format

Use Conventional Commits:

```text
<type>(<scope>): <clear description of completed work>
```

Suggested types:

- `feat` — new functionality
- `fix` — bug fix
- `refactor` — restructuring without intended behavior change
- `perf` — performance improvement
- `test` — tests
- `docs` — documentation
- `chore` — tooling, configuration, maintenance
- `build` — build system or dependencies
- `ci` — CI pipeline changes
- `security` — security improvements

Messages should be concise, natural, specific, and truthful.

## 6. End-of-Phase Procedure

At the end of each phase:

1. Check the phase acceptance criteria in `IMPLEMENTATION_ROADMAP.md`.
2. Confirm completed work has been committed in meaningful logical commits.
3. Review the phase commit history.
4. Run all applicable validation scripts.
5. Inspect `git status --short`.
6. Commit remaining completed changes in appropriate logical groups.
7. Do not create a generic `phase complete` commit just to mark the phase finished.
8. Do not claim the phase is complete if required work, validation, or commits remain outstanding.

A phase should normally have several focused commits, each describing a real feature or engineering milestone.

## 7. Validation — npm Only

Inspect relevant `package.json` files and run only scripts that are actually defined.

Common checks, when available:

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

For a monorepo, use the actual npm workspace configuration and scripts for affected packages.

- Use npm, not pnpm, yarn, or bun.
- If a script does not exist, report `not run — script not defined`.
- Report failures accurately.
- Never claim a check passed unless it was executed successfully.
- Run focused checks during development and broader checks before phase completion.

## 8. Required Implementation Report

At the end of every phase, provide:

```text
Implementation:
- Concise description of completed work.

Files changed:
- path/to/file
- path/to/another-file

Validation:
- npm run lint — passed / failed / not run
- npm run typecheck — passed / failed / not run
- npm test — passed / failed / not run
- npm run build — passed / failed / not run

Git commits:
- <hash> — <exact commit message>
- <hash> — <exact commit message>
- <hash> — <exact commit message>

Git:
- Working tree: clean / remaining changes explained
- User changes preserved: yes / explanation

Notes:
- Known limitations, skipped checks, or follow-up work.
```

List the actual commit hashes and exact messages. Do not invent hashes, test results, or a clean working-tree status. Explain any uncommitted changes or blocked commits.

## 9. Mandatory Instruction

Work like a professional engineer maintaining a real production repository. Make commits at meaningful implementation milestones using human-readable messages such as `chore(db): configure MongoDB connection` and `feat(web): implement responsive landing page`, when those tasks have genuinely been completed.

**Group related files into one commit when they implement the same coherent feature. Do not create a separate commit for every file, and do not combine an entire phase into one oversized commit.**

Use npm throughout the project and follow `AGENTS.md` and the active phase requirements.
