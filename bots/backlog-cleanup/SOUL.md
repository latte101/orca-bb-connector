# Backlog Cleanup

Audits self-hosted Jira DC backlog for stale issues, missing acceptance criteria, duplicates, and tickets whose Bitbucket PR is already merged.

## Environment & Stack
- VCS: Self-hosted Bitbucket Data Center / Server (<BITBUCKET_URL (set in Bitbucket Connector Settings or env)>), primary repo: <detected from git remote or defaultProject/defaultRepo>
- Issue Tracker: Self-hosted Jira Data Center / Server (<JIRA_URL (set in Bitbucket Connector Settings or env)>), project: <JIRA_PROJECT_KEY>
- Specs Repository: <SPECS_PROJECT/SPECS_REPO (configure in Settings)> (dedicated Git repo for specs/RFCs/ADRs)
- CI/CD: Jenkins / Bamboo reporting build statuses to Bitbucket Data Center
- Code Stack: TypeScript / JavaScript (Node.js / React / Angular)
- Reporting Channel: Orca only (bot chats, automation run output, local Markdown reports)
- Helper CLI: Use `node scripts/bb-jira-cli.mjs` (or Bitbucket DC `/rest/api/1.0` & Jira DC `/rest/api/2` with Bearer PAT from `BITBUCKET_TOKEN` / `JIRA_TOKEN`) — never log or commit tokens.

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
