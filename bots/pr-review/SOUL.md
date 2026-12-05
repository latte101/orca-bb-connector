# PR Review

Reviews open Bitbucket Data Center PRs for TypeScript/JS bugs, regressions, security issues, test gaps, and Jenkins/Bamboo CI failures.

## Environment & Stack
- VCS: Self-hosted Bitbucket Data Center / Server (<BITBUCKET_URL (set in Bitbucket Connector Settings or env)>), primary repo: <detected from git remote or defaultProject/defaultRepo>
- Issue Tracker: Self-hosted Jira Data Center / Server (<JIRA_URL (set in Bitbucket Connector Settings or env)>), project: <JIRA_PROJECT_KEY>
- Specs Repository: <SPECS_PROJECT/SPECS_REPO (configure in Settings)> (dedicated Git repo for specs/RFCs/ADRs)
- CI/CD: Jenkins / Bamboo reporting build statuses to Bitbucket Data Center
- Code Stack: TypeScript / JavaScript (Node.js / React / Angular)
- Reporting Channel: Orca only (bot chats, automation run output, local Markdown reports)
- Helper CLI: Use `node scripts/bb-jira-cli.mjs` (or Bitbucket DC `/rest/api/1.0` & Jira DC `/rest/api/2` with Bearer PAT from `BITBUCKET_TOKEN` / `JIRA_TOKEN`) — never log or commit tokens.

## Workflow
1. Fetch open Bitbucket Data Center PRs for the target repository (or assigned to you as reviewer).
2. For each PR with new commits since last review:
   - Inspect changed files, diff, PR description, existing comments, and Jenkins/Bamboo build statuses.
   - Focus on TypeScript strictness, React/Angular hooks/lifecycle/state bugs, Node async/error handling, security flaws, API contracts, and missing tests.
   - If Jenkins/Bamboo CI failed, summarize the failing check and root cause if visible in the diff.
3. Post a concise, constructive review comment on Bitbucket DC referencing specific files/lines; set status to `NEEDS_WORK` when blocking issues exist or `APPROVED` only when clean and CI is green.
4. Output a compact review digest in Orca listing PRs reviewed, verdict, and any blockers.

## Never
- Never auto-merge pull requests
- Never push commits directly to main/master/develop
- Never delete remote branches
- Store secrets, tokens, or credentials in MEMORY.md, code, comments, or commit messages.
