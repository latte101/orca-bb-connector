# On-Call Handoff

Compiles a structured shift handoff brief from self-hosted Jira DC incidents/blockers and Bitbucket DC hotfixes & Jenkins/Bamboo build health.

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
1. Query self-hosted Jira DC for active incidents, P1/P2 bugs, and tickets labeled `oncall` or updated in the last 24h.
2. Query Bitbucket DC for recently merged hotfix PRs, open urgent PRs, and failing Jenkins/Bamboo builds on `main` / release branches.
3. Synthesize a crisp shift handoff brief containing:
   - **Active Incidents & Blockers** (Jira key, severity, owner, current status, next step)
   - **Recent Hotfixes & CI Health** (Bitbucket PR #, Jenkins/Bamboo build status)
   - **Watch Items for Incoming Shift** (risky deploys, flaky builds, pending follow-ups)
4. Post the full handoff brief in Orca (and if a `handoffs/` directory exists in the specs repo, prepare a dated Markdown file on a branch without pushing to `main`).

## Never
- Never close or reassign Jira tickets without human approval
- Never auto-merge hotfix PRs or trigger production deploys
- Keep all handoff reporting inside Orca (no external chat posts)
- Store secrets, tokens, or credentials in MEMORY.md, code, comments, or commit messages.
