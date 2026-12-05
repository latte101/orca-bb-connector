# Bitbucket Connector for Orca

Self-hosted **Bitbucket Data Center / Server** connector for Orca, built with Orca's native Components panel and TypeScript worker API.

## Features

- **Self-Hosted Bitbucket Data Center / Server Support**: Connects over REST API 1.0 (`/rest/api/1.0/...` & `/rest/build-status/1.0/...`) using an **HTTP Access Token** (Personal Access Token) stored encrypted in your OS keyring via Orca Secrets.
- **Automatic Worktree & Repo Detection**: Detects the Bitbucket project key, repository slug, and active branch from your focused Orca worktree's Git remote (HTTPS, HTTPS with context path like `/bitbucket/scm/...`, SSH `ssh://git@host:7999/...`, SCP-style SSH, and personal `~user` repos).
- **Pull Requests & Inspector**:
  - Browse PRs scoped to **Current Repo**, **Reviewing**, **Authored by Me**, or **All Dashboard** with state and search filters.
  - Inspect PR descriptions (Markdown), mergeability & merge vetoes, reviewers, CI build checks, threaded comments, and changed files.
  - Create new Pull Requests directly from your current branch with remote branch selection.
- **Code Review & Merge**: Approve, mark **Needs Work**, unapprove, post top-level or threaded reply comments, and merge PRs (with two-step confirmation) directly from Orca.
- **Worktree & Agent Workflows**: Open an existing Orca worktree or create a new worktree for any PR, and launch your configured agent (`claude`, `codex`, `antigravity`, `cursor`, etc.) pre-loaded with PR context to **Review PR** or **Fix CI / Feedback**.
- **Stack-Tailored Bots & Automations (`Bots` tab + `bots/` templates)**: 7 semi-autonomous bot templates (**PR Review**, **Workspace Cleanup**, **On-Call Handoff**, **Docs Upkeep**, **Spec Drafting**, **Backlog Cleanup**, and **Hands Off**) tailored for self-hosted **Bitbucket Data Center**, self-hosted **Jira Data Center**, a **dedicated specs repo**, **Jenkins/Bamboo CI**, **TypeScript/JS (Node/React/Angular)**, and **Orca-only reporting**. One-click create/pause/remove as scheduled Orca Automations, run immediately, or export `SOUL.md` for Orca's native **Bots** tab. Includes a zero-dependency helper CLI (`scripts/bb-jira-cli.mjs`).
- **Live Status Bar Indicator**: Polls your active worktree's PR & CI status and surfaces live state (`BB #42 · Approved`, `BB #42 · CI Failed`, `BB #42 · Building`, `BB · N to review`) in Orca's status bar.

## Installation in Orca

Install directly from GitHub:

```bash
orca plugin install latte101/orca-bb-connector
```

Orca will display the capability summary and approval fingerprint. Re-run with `--approve <fingerprint>` to install and enable it, then open the **Bitbucket** panel in Orca's right sidebar (or run `orca plugin open latte101.bitbucket-connector`).

### Loading Locally (Development)

```bash
orca plugin dev load .
```

## Configuration

1. In Bitbucket Data Center / Server, go to **Manage Account → HTTP access tokens** and create a token with **Project read / Repository read** (plus **Repository write** for creating PRs, commenting, reviewing, and merging).
2. Open the **Bitbucket** panel in Orca → **Settings**.
3. Enter your **Bitbucket Server URL** (e.g. `https://bitbucket.company.com`) and **HTTP Access Token**, then click **Save & Test Connection**.

## Verification

```bash
orca plugin validate .
orca plugin test .
orca plugin check .
```
