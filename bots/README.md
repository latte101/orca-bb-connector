# Orca Bot Templates (Bitbucket Data Center + Jira Data Center + Specs Repo)

These 7 bot templates are tailored for:

- **VCS**: Self-hosted Bitbucket Data Center / Server
- **Issue Tracker**: Self-hosted Jira Data Center / Server
- **Specs & Docs**: Dedicated Bitbucket specs repository + in-repo Markdown
- **CI/CD & Stack**: Jenkins / Bamboo + TypeScript / JavaScript (Node / React / Angular)
- **Reporting**: Orca only (bot chats, automation logs, local reports)
- **Safety Policy (Semi-Autonomous)**: Bots may post PR review comments, open draft/feature PRs, and add Jira comments/labels, but **never** auto-merge PRs, push directly to `main`, delete remote branches, or close/delete Jira tickets.

## How Bots Talk to Bitbucket & Jira (Out of the Box)

The Orca Bitbucket Connector plugin (`v0.3.0+`) ships a built-in **`bitbucket-jira` MCP server** (`scripts/bb-jira-mcp.mjs`) via `contributes.mcpServers`, plus an `agent.launch.before` hook that passes your saved Bitbucket & Jira URLs/tokens from **Bitbucket → Settings** into launched Orca agents and bots (controlled by the **Share Bitbucket & Jira credentials with Orca Agents & Bots** toggle).

That means **any bot created with these `SOUL.md` files** (whether in Orca's native **Bots** tab or as an Orca Automation) automatically gets native Bitbucket DC & Jira DC MCP tools from any directory:

- **Bitbucket**: `bitbucket_list_prs`, `bitbucket_get_pr`, `bitbucket_get_pr_changes`, `bitbucket_get_commit_builds`, `bitbucket_add_pr_comment`, `bitbucket_set_pr_review`, `bitbucket_create_pr`
- **Jira**: `jira_search_issues`, `jira_get_issue`, `jira_add_comment`, `jira_add_labels`

*(Merge, remote branch deletion, and Jira close/delete tools are intentionally omitted to enforce semi-autonomous safety at the tool boundary.)*

## Included Bots

| Bot | Template File | Default Schedule | Purpose |
| --- | --- | --- | --- |
| **PR Review** | `bots/pr-review/SOUL.md` | Every 2h (weekdays) | Reviews Bitbucket DC PRs & Jenkins/Bamboo CI checks |
| **Workspace Cleanup** | `bots/workspace-cleanup/SOUL.md` | Fridays 18:00 | Audits Orca worktrees against Bitbucket PR merge state |
| **On-Call Handoff** | `bots/oncall-handoff/SOUL.md` | Weekdays 08:00 | Compiles shift handoff from Jira DC incidents & Bitbucket hotfixes |
| **Docs Upkeep** | `bots/docs-upkeep/SOUL.md` | Mon & Thu 10:00 | Detects doc drift from merged PRs and opens draft doc PRs |
| **Spec Drafting** | `bots/spec-drafting/SOUL.md` | Weekdays 09:00 | Turns Jira `needs-spec` tickets into spec PRs in your specs repo |
| **Backlog Cleanup** | `bots/backlog-cleanup/SOUL.md` | Mondays 09:00 | Triages stale/duplicate/merged-PR Jira backlog tickets |
| **Hands Off** | `bots/hands-off/SOUL.md` | Every 3h (weekdays) | Implements `orca-ready` Jira tickets end-to-end up to PR creation |

## Using Them in Orca's Native **Bots** Tab

1. Configure your Bitbucket DC & Jira DC URLs + Personal Access Tokens once in **Bitbucket → Settings** (leave **Share Bitbucket & Jira credentials with Orca Agents & Bots** enabled).
2. Create a bot in Orca's **Bots** tab (or reuse an existing bot).
3. Replace `~/.orca/bots/<bot-name>/SOUL.md` with the matching file from `bots/<id>/SOUL.md` (or click **Export SOUL.md** in **Bitbucket → Bots** to save a version pre-filled with your URLs and repos).
4. Start chatting with or scheduling that bot — it will call the `bitbucket-jira` MCP tools directly!
