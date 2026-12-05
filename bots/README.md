# Orca Bot Templates (Bitbucket Data Center + Jira Data Center + Specs Repo)

These 7 bot templates are tailored for:

- **VCS**: Self-hosted Bitbucket Data Center / Server
- **Issue Tracker**: Self-hosted Jira Data Center / Server
- **Specs & Docs**: Dedicated Bitbucket specs repository + in-repo Markdown
- **CI/CD & Stack**: Jenkins / Bamboo + TypeScript / JavaScript (Node / React / Angular)
- **Reporting**: Orca only (bot chats, automation logs, local reports)
- **Safety Policy (Semi-Autonomous)**: Bots may post PR review comments, open draft/feature PRs, and add Jira comments/labels, but **never** auto-merge PRs, push directly to `main`, delete remote branches, or close/delete Jira tickets.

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

## Two Ways to Use Them in Orca

### 1. One-Click via the Bitbucket Connector Plugin (**Bots** tab)
Open the **Bitbucket** panel in Orca's right sidebar → **Bots** tab:
- Click **Create Automation** on any bot to register it as a scheduled Orca Automation (appears in Orca's **Automations** page, pre-filled with your Bitbucket URL, Jira URL, Jira Project Key, and Specs Repo from Settings).
- Click **Run Now** to launch the bot immediately in your active worktree.
- Click **Save SOUL.md** to export a customized `SOUL.md` ready for Orca's native **Bots** tab.

### 2. Inside Orca's Native **Bots** Tab
Orca's native Bots tab does not currently let third-party plugins inject custom bot cards directly, so to run any of these as a chat-based Orca Bot:
1. Open Orca's **Bots** tab and create a new bot (pick the matching built-in template or custom bot).
2. Replace `~/.orca/bots/<bot-name>/SOUL.md` with the matching file from `bots/<id>/SOUL.md` (or the personalized file exported from the Bitbucket panel's **Bots** tab).
3. Export `BITBUCKET_URL`, `BITBUCKET_TOKEN`, `JIRA_URL`, and `JIRA_TOKEN` in your shell environment so the bot can call `node scripts/bb-jira-cli.mjs`.
