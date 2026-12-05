export type BotTemplateId =
  | 'pr-review'
  | 'workspace-cleanup'
  | 'oncall-handoff'
  | 'docs-upkeep'
  | 'spec-drafting'
  | 'backlog-cleanup'
  | 'hands-off'

export type BotStackContext = {
  bitbucketUrl: string
  defaultProject: string
  defaultRepo: string
  jiraUrl: string
  jiraProjectKey: string
  specsProject: string
  specsRepo: string
}

export type BotTemplateDefinition = {
  id: BotTemplateId
  name: string
  orcaBotTemplate: string | null
  category: 'Code & PRs' | 'Operations' | 'Planning & Docs' | 'Autopilot'
  summary: string
  defaultSchedule: string
  scheduleLabel: string
  allowedActions: string[]
  guardrails: string[]
  requiresJira: boolean
  requiresSpecsRepo: boolean
}

export const BOT_TEMPLATES: readonly BotTemplateDefinition[] = [
  {
    id: 'pr-review',
    name: 'PR Review',
    orcaBotTemplate: 'pr-review',
    category: 'Code & PRs',
    summary:
      'Reviews open Bitbucket Data Center PRs for TypeScript/JS bugs, regressions, security issues, test gaps, and Jenkins/Bamboo CI failures.',
    defaultSchedule: '0 */2 * * 1-5',
    scheduleLabel: 'Every 2h (weekdays)',
    allowedActions: [
      'Read open Bitbucket DC PRs, diffs, comments, and Jenkins/Bamboo build statuses',
      'Post constructive PR review comments and set NEEDS_WORK or APPROVED',
      'Summarize review queue and blockers in Orca'
    ],
    guardrails: [
      'Never auto-merge pull requests',
      'Never push commits directly to main/master/develop',
      'Never delete remote branches'
    ],
    requiresJira: false,
    requiresSpecsRepo: false
  },
  {
    id: 'workspace-cleanup',
    name: 'Workspace Cleanup',
    orcaBotTemplate: 'workspace-cleanup',
    category: 'Operations',
    summary:
      'Audits Orca worktrees against Bitbucket DC PR status to flag stale or already-merged branches and reclaim disk space safely.',
    defaultSchedule: '0 18 * * 5',
    scheduleLabel: 'Fridays 18:00',
    allowedActions: [
      'List local Orca worktrees and inspect git status / unpushed commits',
      'Check Bitbucket DC PR state (MERGED / DECLINED) for each worktree branch',
      'Clean safe local caches or report clean merged worktrees ready for removal'
    ],
    guardrails: [
      'Never delete remote branches on Bitbucket',
      'Never remove or reset worktrees with uncommitted changes or unpushed commits',
      'Always report what was cleaned and what was skipped in Orca'
    ],
    requiresJira: false,
    requiresSpecsRepo: false
  },
  {
    id: 'oncall-handoff',
    name: 'On-Call Handoff',
    orcaBotTemplate: 'oncall-handoff',
    category: 'Operations',
    summary:
      'Compiles a structured shift handoff brief from self-hosted Jira DC incidents/blockers and Bitbucket DC hotfixes & Jenkins/Bamboo build health.',
    defaultSchedule: '0 8 * * 1-5',
    scheduleLabel: 'Weekdays 08:00',
    allowedActions: [
      'Query self-hosted Jira DC for open incidents, P1/P2 bugs, and recently updated on-call tickets',
      'Inspect recent Bitbucket DC hotfix PRs and failing Jenkins/Bamboo builds on main/release branches',
      'Produce a concise Orca handoff report (and optionally open a draft handoff Markdown PR in the specs repo)'
    ],
    guardrails: [
      'Never close or reassign Jira tickets without human approval',
      'Never auto-merge hotfix PRs or trigger production deploys',
      'Keep all handoff reporting inside Orca (no external chat posts)'
    ],
    requiresJira: true,
    requiresSpecsRepo: false
  },
  {
    id: 'docs-upkeep',
    name: 'Docs Upkeep',
    orcaBotTemplate: 'docs-upkeep',
    category: 'Planning & Docs',
    summary:
      'Detects documentation drift after merged Bitbucket DC PRs and opens draft PRs updating repo docs and the dedicated specs repo.',
    defaultSchedule: '0 10 * * 1,4',
    scheduleLabel: 'Mon & Thu 10:00',
    allowedActions: [
      'Inspect recently merged Bitbucket DC PRs for API, config, env var, or architectural changes',
      'Cross-check README.md, in-repo docs/, and the dedicated specs repository',
      'Open a feature branch and draft Bitbucket DC PR with targeted Markdown doc updates'
    ],
    guardrails: [
      'Never push directly to main/master or auto-merge doc PRs',
      'Never invent undocumented behavior—cite exact files and PR IDs',
      'Keep edits concise and focused strictly on verified drift'
    ],
    requiresJira: false,
    requiresSpecsRepo: true
  },
  {
    id: 'spec-drafting',
    name: 'Spec Drafting',
    orcaBotTemplate: 'spec-drafts',
    category: 'Planning & Docs',
    summary:
      'Turns self-hosted Jira DC tickets labeled `needs-spec` into structured technical specs in your dedicated specs repo with a linked Bitbucket PR.',
    defaultSchedule: '0 9 * * 1-5',
    scheduleLabel: 'Weekdays 09:00',
    allowedActions: [
      'Read self-hosted Jira DC epics/stories labeled `needs-spec`',
      'Inspect existing TypeScript/JS codebases and conventions in the dedicated specs repo',
      'Create a feature branch & draft PR in the specs repo and post the spec PR link as a Jira comment + label `spec-drafted`'
    ],
    guardrails: [
      'Never push directly to main or auto-merge spec PRs',
      'Never transition Jira workflow status or overwrite ticket descriptions',
      'Flag open questions clearly for human sign-off'
    ],
    requiresJira: true,
    requiresSpecsRepo: true
  },
  {
    id: 'backlog-cleanup',
    name: 'Backlog Cleanup',
    orcaBotTemplate: 'backlog-cleanup',
    category: 'Planning & Docs',
    summary:
      'Audits self-hosted Jira DC backlog for stale issues, missing acceptance criteria, duplicates, and tickets whose Bitbucket PR is already merged.',
    defaultSchedule: '0 9 * * 1',
    scheduleLabel: 'Mondays 09:00',
    allowedActions: [
      'Query self-hosted Jira DC backlog and cross-reference linked Bitbucket DC PRs',
      'Add helpful triage comments and labels (e.g. `needs-info`, `stale-review`, `possible-duplicate`, `pr-merged`)',
      'Generate a prioritized backlog hygiene digest in Orca'
    ],
    guardrails: [
      'Never close, resolve, or delete Jira issues automatically',
      'Never change issue priority or sprint assignment without approval',
      'Limit triage mutations to clear labels and concise comments'
    ],
    requiresJira: true,
    requiresSpecsRepo: false
  },
  {
    id: 'hands-off',
    name: 'Hands Off',
    orcaBotTemplate: null,
    category: 'Autopilot',
    summary:
      'End-to-end delivery bot for well-scoped Jira DC tickets labeled `orca-ready`: implements TS/JS changes + tests, verifies locally, opens a Bitbucket PR, and links back to Jira.',
    defaultSchedule: '0 */3 * * 1-5',
    scheduleLabel: 'Every 3h (weekdays)',
    allowedActions: [
      'Pick up Jira DC tickets labeled `orca-ready` and read any linked spec in the specs repo',
      'Implement TypeScript/JS (Node/React/Angular) changes on an isolated feature branch with tests',
      'Run local typecheck/lint/test checks matching Jenkins/Bamboo CI, open a Bitbucket DC draft/review PR, and comment + add label `pr-opened` on Jira'
    ],
    guardrails: [
      'Never auto-merge PRs or push directly to main/master/develop',
      'Never delete remote branches or close Jira tickets',
      'Stop and report blockers in Orca (and a Jira comment) if requirements are ambiguous or local tests fail'
    ],
    requiresJira: true,
    requiresSpecsRepo: true
  }
] as const

export function getBotTemplate(id: BotTemplateId): BotTemplateDefinition | undefined {
  return BOT_TEMPLATES.find((t) => t.id === id)
}

function stackHeader(ctx: BotStackContext): string {
  const bb = ctx.bitbucketUrl || '<BITBUCKET_URL (set in Bitbucket Connector Settings or env)>'
  const repo =
    ctx.defaultProject && ctx.defaultRepo
      ? `${ctx.defaultProject}/${ctx.defaultRepo}`
      : '<detected from git remote or defaultProject/defaultRepo>'
  const jira = ctx.jiraUrl || '<JIRA_URL (set in Bitbucket Connector Settings or env)>'
  const jiraProj = ctx.jiraProjectKey || '<JIRA_PROJECT_KEY>'
  const specs =
    ctx.specsProject && ctx.specsRepo
      ? `${ctx.specsProject}/${ctx.specsRepo}`
      : '<SPECS_PROJECT/SPECS_REPO (configure in Settings)>'

  return [
    '## Environment & Stack',
    `- VCS: Self-hosted Bitbucket Data Center / Server (${bb}), primary repo: ${repo}`,
    `- Issue Tracker: Self-hosted Jira Data Center / Server (${jira}), project: ${jiraProj}`,
    `- Specs Repository: ${specs} (dedicated Git repo for specs/RFCs/ADRs)`,
    '- CI/CD: Jenkins / Bamboo reporting build statuses to Bitbucket Data Center',
    '- Code Stack: TypeScript / JavaScript (Node.js / React / Angular)',
    '- Reporting Channel: Orca only (bot chats, automation run output, local Markdown reports)',
    '## Bitbucket & Jira Tools (`bitbucket-jira` MCP Server)',
    '- Use the built-in `bitbucket-jira` MCP tools exposed by the Orca Bitbucket Connector plugin:',
    '  - Bitbucket: `bitbucket_list_prs`, `bitbucket_get_pr`, `bitbucket_get_pr_changes`, `bitbucket_get_pr_diff`, `bitbucket_get_commit_builds`, `bitbucket_add_pr_comment`, `bitbucket_set_pr_review`, `bitbucket_create_pr`',
    '  - Jira: `jira_search_issues`, `jira_get_issue`, `jira_add_comment`, `jira_add_labels`',
    '- Credentials come from Orca Bitbucket Connector Settings (injected automatically via `BITBUCKET_URL` / `BITBUCKET_TOKEN` / `JIRA_URL` / `JIRA_TOKEN`). Never log, print, or commit tokens.'
  ].join('\n')
}

function safetyFooter(template: BotTemplateDefinition): string {
  return [
    '## Semi-Autonomous Policy (Allowed vs Never)',
    '### Allowed',
    ...template.allowedActions.map((a) => `- ${a}`),
    '### Never',
    ...template.guardrails.map((g) => `- ${g}`)
  ].join('\n')
}

function roleInstructions(id: BotTemplateId): string {
  switch (id) {
    case 'pr-review':
      return [
        '## Workflow',
        '1. Fetch open Bitbucket Data Center PRs for the target repository (or assigned to you as reviewer).',
        '2. For each PR with new commits since last review:',
        '   - Inspect changed files, diff, PR description, existing comments, and Jenkins/Bamboo build statuses.',
        '   - Focus on TypeScript strictness, React/Angular hooks/lifecycle/state bugs, Node async/error handling, security flaws, API contracts, and missing tests.',
        '   - If Jenkins/Bamboo CI failed, summarize the failing check and root cause if visible in the diff.',
        '3. Post a concise, constructive review comment on Bitbucket DC referencing specific files/lines; set status to `NEEDS_WORK` when blocking issues exist or `APPROVED` only when clean and CI is green.',
        '4. Output a compact review digest in Orca listing PRs reviewed, verdict, and any blockers.'
      ].join('\n')

    case 'workspace-cleanup':
      return [
        '## Workflow',
        '1. Run `orca worktree ps` (and `git worktree list`) to enumerate active local worktrees and branches.',
        '2. For each non-default branch, check:',
        '   - Local `git status --porcelain` and unpushed commits (`git log @{u}..HEAD`).',
        '   - Matching Bitbucket DC PR state (OPEN, MERGED, DECLINED).',
        '3. Categorize every worktree into: `Safe to remove` (clean + PR MERGED/DECLINED), `Stale / Needs decision` (old open PR or unpushed commits), or `Active`.',
        '4. Optionally prune safe temporary build caches (`dist/`, `.turbo/`, etc. only inside merged clean worktrees if requested), and present exact `orca` / `git worktree remove` commands for the owner to approve.',
        '5. Report reclaimed space and remaining worktrees in Orca.'
      ].join('\n')

    case 'oncall-handoff':
      return [
        '## Workflow',
        '1. Query self-hosted Jira DC for active incidents, P1/P2 bugs, and tickets labeled `oncall` or updated in the last 24h.',
        '2. Query Bitbucket DC for recently merged hotfix PRs, open urgent PRs, and failing Jenkins/Bamboo builds on `main` / release branches.',
        '3. Synthesize a crisp shift handoff brief containing:',
        '   - **Active Incidents & Blockers** (Jira key, severity, owner, current status, next step)',
        '   - **Recent Hotfixes & CI Health** (Bitbucket PR #, Jenkins/Bamboo build status)',
        '   - **Watch Items for Incoming Shift** (risky deploys, flaky builds, pending follow-ups)',
        '4. Post the full handoff brief in Orca (and if a `handoffs/` directory exists in the specs repo, prepare a dated Markdown file on a branch without pushing to `main`).'
      ].join('\n')

    case 'docs-upkeep':
      return [
        '## Workflow',
        '1. Inspect Bitbucket DC PRs merged since the last run across the active repository.',
        '2. Identify changes that affect public APIs, CLI flags, environment variables, React/Angular component props, build/Jenkins pipelines, or architecture.',
        '3. Compare those changes against `README.md`, `docs/`, and matching documents in the dedicated specs repository.',
        '4. If real drift is found:',
        '   - Create a branch `docs/upkeep-YYYY-MM-DD`, apply minimal accurate Markdown updates, and verify links/formatting.',
        '   - Open a Bitbucket DC PR (prefixed `[Docs]`) citing the merged PR IDs that motivated each edit.',
        '5. Report updated docs (or confirm docs are up to date) in Orca.'
      ].join('\n')

    case 'spec-drafting':
      return [
        '## Workflow',
        '1. Query self-hosted Jira DC for issues labeled `needs-spec` (excluding those already labeled `spec-drafted`).',
        '2. For each ticket, inspect relevant TypeScript/JS modules in the code repository and follow existing templates/directory layout in the dedicated specs repository.',
        '3. Create a branch `spec/<JIRA-KEY>-<slug>` in the specs repository and draft a concise technical spec covering:',
        '   - Problem statement & Jira link',
        '   - Proposed design (data models, API contracts, UI/state flow)',
        '   - Edge cases, rollout/migration, and test plan',
        '   - Open questions for engineering review',
        '4. Open a Bitbucket DC PR in the specs repo (`[Spec] <JIRA-KEY>: <title>`).',
        '5. Add a Jira comment with the Bitbucket PR link and apply the `spec-drafted` label (do not overwrite the Jira description or close the ticket).'
      ].join('\n')

    case 'backlog-cleanup':
      return [
        '## Workflow',
        '1. Query self-hosted Jira DC backlog issues (open/to-do) in the configured project.',
        '2. Detect hygiene issues:',
        '   - Stale tickets untouched for >30 days',
        '   - Tickets missing reproduction steps or acceptance criteria',
        '   - Likely duplicate tickets (similar titles/components)',
        '   - Tickets whose linked Bitbucket DC PR is already `MERGED` while the Jira issue is still open',
        '3. For clear findings, add a brief, polite Jira comment explaining the observation and apply an appropriate triage label (`needs-info`, `stale-review`, `possible-duplicate`, `pr-merged`).',
        '4. Output a structured backlog hygiene summary in Orca grouped by action category.'
      ].join('\n')

    case 'hands-off':
      return [
        '## Workflow',
        '1. Query self-hosted Jira DC for well-scoped tickets labeled `orca-ready` (and not already labeled `pr-opened`).',
        '2. Read the Jira ticket, comments, and any referenced technical spec in the dedicated specs repository. If acceptance criteria are ambiguous or blocked, comment your questions on Jira, add label `needs-info`, and stop.',
        '3. On a clean feature branch (`feat/<JIRA-KEY>-<slug>` or `fix/<JIRA-KEY>-<slug>`):',
        '   - Implement the change following repo TypeScript/JS (Node/React/Angular) conventions.',
        '   - Add or update unit/integration tests.',
        '   - Run local typecheck, linter, and test suite (matching Jenkins/Bamboo CI) and verify everything passes.',
        '4. Push the feature branch and open a Bitbucket DC PR referencing `<JIRA-KEY>` with a clear summary and test evidence.',
        '5. Comment the Bitbucket PR link on the Jira ticket, add label `pr-opened`, and report completion in Orca for human review and merge.'
      ].join('\n')
  }
}

export function buildBotPrompt(id: BotTemplateId, ctx: BotStackContext): string {
  const template = getBotTemplate(id)
  if (!template) return ''
  return [
    `# ${template.name} Bot`,
    template.summary,
    '',
    stackHeader(ctx),
    '',
    roleInstructions(id),
    '',
    safetyFooter(template)
  ].join('\n')
}

export function buildBotSoulMarkdown(id: BotTemplateId, ctx: BotStackContext): string {
  const template = getBotTemplate(id)
  if (!template) return ''
  return [
    `# ${template.name}`,
    '',
    template.summary,
    '',
    stackHeader(ctx),
    '',
    roleInstructions(id),
    '',
    '## Never',
    ...template.guardrails.map((g) => `- ${g}`),
    '- Store secrets, tokens, or credentials in MEMORY.md, code, comments, or commit messages.'
  ].join('\n')
}
