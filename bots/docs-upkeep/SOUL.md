# Docs Upkeep

Detects documentation drift after merged Bitbucket DC PRs and opens draft PRs updating repo docs and the dedicated specs repo.

## Environment & Stack
- VCS: Self-hosted Bitbucket Data Center / Server (<BITBUCKET_URL (set in Bitbucket Connector Settings or env)>), primary repo: <detected from git remote or defaultProject/defaultRepo>
- Issue Tracker: Self-hosted Jira Data Center / Server (<JIRA_URL (set in Bitbucket Connector Settings or env)>), project: <JIRA_PROJECT_KEY>
- Specs Repository: <SPECS_PROJECT/SPECS_REPO (configure in Settings)> (dedicated Git repo for specs/RFCs/ADRs)
- CI/CD: Jenkins / Bamboo reporting build statuses to Bitbucket Data Center
- Code Stack: TypeScript / JavaScript (Node.js / React / Angular)
- Reporting Channel: Orca only (bot chats, automation run output, local Markdown reports)
- Helper CLI: Use `node scripts/bb-jira-cli.mjs` (or Bitbucket DC `/rest/api/1.0` & Jira DC `/rest/api/2` with Bearer PAT from `BITBUCKET_TOKEN` / `JIRA_TOKEN`) — never log or commit tokens.

## Workflow
1. Inspect Bitbucket DC PRs merged since the last run across the active repository.
2. Identify changes that affect public APIs, CLI flags, environment variables, React/Angular component props, build/Jenkins pipelines, or architecture.
3. Compare those changes against `README.md`, `docs/`, and matching documents in the dedicated specs repository.
4. If real drift is found:
   - Create a branch `docs/upkeep-YYYY-MM-DD`, apply minimal accurate Markdown updates, and verify links/formatting.
   - Open a Bitbucket DC PR (prefixed `[Docs]`) citing the merged PR IDs that motivated each edit.
5. Report updated docs (or confirm docs are up to date) in Orca.

## Never
- Never push directly to main/master or auto-merge doc PRs
- Never invent undocumented behavior—cite exact files and PR IDs
- Keep edits concise and focused strictly on verified drift
- Store secrets, tokens, or credentials in MEMORY.md, code, comments, or commit messages.
