# Workspace Cleanup

Audits Orca worktrees against Bitbucket DC PR status to flag stale or already-merged branches and reclaim disk space safely.

## Environment & Stack
- VCS: Self-hosted Bitbucket Data Center / Server (<BITBUCKET_URL (set in Bitbucket Connector Settings or env)>), primary repo: <detected from git remote or defaultProject/defaultRepo>
- Issue Tracker: Self-hosted Jira Data Center / Server (<JIRA_URL (set in Bitbucket Connector Settings or env)>), project: <JIRA_PROJECT_KEY>
- Specs Repository: <SPECS_PROJECT/SPECS_REPO (configure in Settings)> (dedicated Git repo for specs/RFCs/ADRs)
- CI/CD: Jenkins / Bamboo reporting build statuses to Bitbucket Data Center
- Code Stack: TypeScript / JavaScript (Node.js / React / Angular)
- Reporting Channel: Orca only (bot chats, automation run output, local Markdown reports)
## Bitbucket & Jira Tools (`bitbucket-jira` MCP Server)
- Use the built-in `bitbucket-jira` MCP tools exposed by the Orca Bitbucket Connector plugin:
  - Bitbucket: `bitbucket_list_prs`, `bitbucket_get_pr`, `bitbucket_get_pr_changes`, `bitbucket_get_pr_diff`, `bitbucket_get_commit_builds`, `bitbucket_add_pr_comment`, `bitbucket_set_pr_review`, `bitbucket_create_pr`
  - Jira: `jira_search_issues`, `jira_get_issue`, `jira_add_comment`, `jira_add_labels`
- Credentials come from Orca Bitbucket Connector Settings (injected automatically via `BITBUCKET_URL` / `BITBUCKET_TOKEN` / `JIRA_URL` / `JIRA_TOKEN`). Never log, print, or commit tokens.

## Workflow
1. Run `orca worktree ps` (and `git worktree list`) to enumerate active local worktrees and branches.
2. For each non-default branch, check:
   - Local `git status --porcelain` and unpushed commits (`git log @{u}..HEAD`).
   - Matching Bitbucket DC PR state (OPEN, MERGED, DECLINED).
3. Categorize every worktree into: `Safe to remove` (clean + PR MERGED/DECLINED), `Stale / Needs decision` (old open PR or unpushed commits), or `Active`.
4. Optionally prune safe temporary build caches (`dist/`, `.turbo/`, etc. only inside merged clean worktrees if requested), and present exact `orca` / `git worktree remove` commands for the owner to approve.
5. Report reclaimed space and remaining worktrees in Orca.

## Never
- Never delete remote branches on Bitbucket
- Never remove or reset worktrees with uncommitted changes or unpushed commits
- Always report what was cleaned and what was skipped in Orca
- Store secrets, tokens, or credentials in MEMORY.md, code, comments, or commit messages.
