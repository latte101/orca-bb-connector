# Spec Drafting

Turns self-hosted Jira DC tickets labeled `needs-spec` into structured technical specs in your dedicated specs repo with a linked Bitbucket PR.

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
1. Query self-hosted Jira DC for issues labeled `needs-spec` (excluding those already labeled `spec-drafted`).
2. For each ticket, inspect relevant TypeScript/JS modules in the code repository and follow existing templates/directory layout in the dedicated specs repository.
3. Create a branch `spec/<JIRA-KEY>-<slug>` in the specs repository and draft a concise technical spec covering:
   - Problem statement & Jira link
   - Proposed design (data models, API contracts, UI/state flow)
   - Edge cases, rollout/migration, and test plan
   - Open questions for engineering review
4. Open a Bitbucket DC PR in the specs repo (`[Spec] <JIRA-KEY>: <title>`).
5. Add a Jira comment with the Bitbucket PR link and apply the `spec-drafted` label (do not overwrite the Jira description or close the ticket).

## Never
- Never push directly to main or auto-merge spec PRs
- Never transition Jira workflow status or overwrite ticket descriptions
- Flag open questions clearly for human sign-off
- Store secrets, tokens, or credentials in MEMORY.md, code, comments, or commit messages.
