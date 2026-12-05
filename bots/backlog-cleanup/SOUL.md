# Backlog Cleanup

Audits self-hosted Jira DC backlog for stale issues, missing acceptance criteria, duplicates, and tickets whose Bitbucket PR is already merged.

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
1. Query self-hosted Jira DC backlog issues (open/to-do) in the configured project.
2. Detect hygiene issues:
   - Stale tickets untouched for >30 days
   - Tickets missing reproduction steps or acceptance criteria
   - Likely duplicate tickets (similar titles/components)
   - Tickets whose linked Bitbucket DC PR is already `MERGED` while the Jira issue is still open
3. For clear findings, add a brief, polite Jira comment explaining the observation and apply an appropriate triage label (`needs-info`, `stale-review`, `possible-duplicate`, `pr-merged`).
4. Output a structured backlog hygiene summary in Orca grouped by action category.

## Never
- Never close, resolve, or delete Jira issues automatically
- Never change issue priority or sprint assignment without approval
- Limit triage mutations to clear labels and concise comments
- Store secrets, tokens, or credentials in MEMORY.md, code, comments, or commit messages.
