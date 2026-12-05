import type { Disposable, HostCallError, OrcaWorkerApi } from 'orca/worker'
import {
  BitbucketClient,
  BitbucketError,
  extractJiraKeys,
  normalizeBaseUrl,
  summarizeBuilds,
  type BitbucketBuild,
  type BitbucketChangedFile,
  type BitbucketComment,
  type BitbucketPullRequest,
  type FetchLike
} from './bitbucket.ts'
import { detectGitRemote, makePrWorktreeName, parseBitbucketRemote } from './git.ts'
import { JiraClient, JiraError, type JiraIssueSummary, type JiraServerInfo } from './jira.ts'
import type {
  PluginConfigState,
  PrDetailPayload,
  PrWorktreeMode,
  RepoCoords,
  WorkspaceBitbucketStatus
} from './protocol.ts'

const TOKEN_SECRET_KEY = 'bitbucket.httpAccessToken'
const JIRA_TOKEN_SECRET_KEY = 'jira.personalAccessToken'
const WATCHED_PRS_KEY = 'bitbucket.watchedPrs'
const STATUS_BAR_ID = 'bitbucket-status'
const MIN_POLL_SECONDS = 15

export type WorkerDeps = {
  fetchImpl?: FetchLike
  detectGitRemoteImpl?: (repoPath: string) => Promise<string | null>
  now?: () => number
  enablePolling?: boolean
}

type WatchedPrSnapshot = {
  projectKey: string
  repoSlug: string
  prId: number
  state?: string
  buildState?: string
  approvedCount?: number
  needsWorkCount?: number
  commentCount?: number
}

function prKey(projectKey: string, repoSlug: string, prId: number): string {
  return `${projectKey}/${repoSlug}#${prId}`
}

function toHostError(error: unknown): Error & { code: string } {
  if (error instanceof BitbucketError || error instanceof JiraError) {
    const wrapped = new Error(error.message) as Error & { code: string }
    wrapped.code = error.code
    return wrapped
  }
  if (error instanceof Error && 'code' in error && typeof (error as HostCallError).code === 'string') {
    return error as Error & { code: string }
  }
  const wrapped = new Error(error instanceof Error ? error.message : String(error)) as Error & {
    code: string
  }
  wrapped.code = 'action_failed'
  return wrapped
}

function readStringSetting(settings: Record<string, unknown>, key: string, fallback = ''): string {
  const val = settings[key]
  return typeof val === 'string' ? val.trim() : fallback
}

function readNumberSetting(settings: Record<string, unknown>, key: string, fallback: number): number {
  const val = settings[key]
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback
}

function readBooleanSetting(
  settings: Record<string, unknown>,
  key: string,
  fallback: boolean
): boolean {
  const val = settings[key]
  return typeof val === 'boolean' ? val : fallback
}

function buildAgentPrompt(
  mode: Exclude<PrWorktreeMode, 'open'>,
  pr: BitbucketPullRequest,
  builds: readonly BitbucketBuild[],
  comments: readonly BitbucketComment[],
  changes: readonly BitbucketChangedFile[]
): string {
  const header = [
    `Bitbucket Pull Request #${pr.id}: ${pr.title}`,
    `Repository: ${pr.projectKey}/${pr.repoSlug}`,
    `Branch: ${pr.fromBranch} -> ${pr.toBranch}`,
    `Author: ${pr.author.displayName}`,
    pr.url ? `URL: ${pr.url}` : ''
  ]
    .filter(Boolean)
    .join('\n')

  const changedList =
    changes.length > 0
      ? `Changed files (${changes.length}):\n${changes
          .slice(0, 30)
          .map((f) => `- [${f.type}] ${f.path}`)
          .join('\n')}`
      : ''

  if (mode === 'review') {
    const desc = pr.description ? `Description:\n${pr.description}` : ''
    return [
      'Please review this Bitbucket pull request carefully for bugs, edge cases, regressions, and test coverage.',
      header,
      desc,
      changedList,
      'Inspect the branch diff locally and provide concise, actionable review feedback organized by severity.'
    ]
      .filter(Boolean)
      .join('\n\n')
  }

  const failingBuilds = builds.filter((b) => b.state === 'FAILED' || b.state === 'CANCELLED')
  const buildSection =
    failingBuilds.length > 0
      ? `Failing CI checks:\n${failingBuilds
          .map((b) => `- ${b.name}: ${b.description || b.state}${b.url ? ` (${b.url})` : ''}`)
          .join('\n')}`
      : ''

  const unresolvedComments = comments.filter((c) => c.state !== 'RESOLVED')
  const commentSection =
    unresolvedComments.length > 0
      ? `Open PR comments:\n${unresolvedComments
          .slice(0, 15)
          .map((c) => {
            const loc = c.path ? ` (${c.path}${c.line ? `:${c.line}` : ''})` : ''
            return `- ${c.author.displayName}${loc}: ${c.text}`
          })
          .join('\n')}`
      : ''

  return [
    'Please investigate and address the failing CI checks and/or review feedback on this Bitbucket pull request.',
    header,
    buildSection,
    commentSection,
    changedList,
    'Make the necessary fixes, run relevant tests locally, and summarize what changed.'
  ]
    .filter(Boolean)
    .join('\n\n')
}

let activeStop: (() => void) | null = null

export function createBitbucketWorker(deps: WorkerDeps = {}) {
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch
  const detectRemote = deps.detectGitRemoteImpl ?? detectGitRemote
  const now = deps.now ?? (() => Date.now())
  const enablePolling = deps.enablePolling ?? true

  return function activate(orca: OrcaWorkerApi): void {
    const disposables: Disposable[] = []
    let pollTimer: ReturnType<typeof setInterval> | null = null
    let cachedClientKey = ''
    let cachedClient: BitbucketClient | null = null
    let lastStatus: WorkspaceBitbucketStatus | null = null
    let refreshInFlight: Promise<WorkspaceBitbucketStatus> | null = null

    async function readConfig(): Promise<PluginConfigState & { token: string; jiraToken: string }> {
      const [settings, tokenRaw, jiraTokenRaw] = await Promise.all([
        orca.settings.get(),
        orca.secrets.get(TOKEN_SECRET_KEY),
        orca.secrets.get(JIRA_TOKEN_SECRET_KEY)
      ])
      const baseUrl = normalizeBaseUrl(readStringSetting(settings, 'baseUrl'))
      const token = (tokenRaw ?? '').trim()
      const defaultProject = readStringSetting(settings, 'defaultProject').toUpperCase()
      const defaultRepo = readStringSetting(settings, 'defaultRepo')
      const jiraBaseUrl = normalizeBaseUrl(readStringSetting(settings, 'jiraBaseUrl'))
      const jiraToken = (jiraTokenRaw ?? '').trim()
      const jiraProjectKey = readStringSetting(settings, 'jiraProjectKey').toUpperCase()
      const specsProject = readStringSetting(settings, 'specsProject').toUpperCase()
      const specsRepo = readStringSetting(settings, 'specsRepo')
      const defaultAgent = readStringSetting(settings, 'defaultAgent', 'claude') || 'claude'
      const pollIntervalSeconds = readNumberSetting(settings, 'pollIntervalSeconds', 60)
      const shareCredentialsWithAgents = readBooleanSetting(
        settings,
        'shareCredentialsWithAgents',
        true
      )

      return {
        baseUrl,
        token,
        hasToken: token.length > 0,
        defaultProject,
        defaultRepo,
        jiraBaseUrl,
        jiraToken,
        hasJiraToken: jiraToken.length > 0,
        jiraProjectKey,
        specsProject,
        specsRepo,
        defaultAgent,
        pollIntervalSeconds,
        shareCredentialsWithAgents,
        configured: Boolean(baseUrl && token),
        jiraConfigured: Boolean(jiraBaseUrl && jiraToken)
      }
    }

    function publicConfig(
      cfg: PluginConfigState & { token?: string; jiraToken?: string }
    ): PluginConfigState {
      return {
        baseUrl: cfg.baseUrl,
        hasToken: cfg.hasToken,
        defaultProject: cfg.defaultProject,
        defaultRepo: cfg.defaultRepo,
        jiraBaseUrl: cfg.jiraBaseUrl,
        hasJiraToken: cfg.hasJiraToken,
        jiraProjectKey: cfg.jiraProjectKey,
        specsProject: cfg.specsProject,
        specsRepo: cfg.specsRepo,
        defaultAgent: cfg.defaultAgent,
        pollIntervalSeconds: cfg.pollIntervalSeconds,
        shareCredentialsWithAgents: cfg.shareCredentialsWithAgents,
        configured: cfg.configured,
        jiraConfigured: cfg.jiraConfigured
      }
    }

    async function readWatchedPrs(): Promise<Record<string, WatchedPrSnapshot>> {
      const raw = await orca.storage.get(WATCHED_PRS_KEY)
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
      return raw as Record<string, WatchedPrSnapshot>
    }

    async function saveWatchedPrs(map: Record<string, WatchedPrSnapshot>): Promise<void> {
      await orca.storage.set(WATCHED_PRS_KEY, map)
    }

    async function notify(title: string, body: string): Promise<void> {
      if (!orca.host.has('notifications.show')) return
      await orca.host.call('notifications.show', { title, body }).catch(() => {
        // Ignore when notifications are unavailable.
      })
    }

    async function getClient(): Promise<BitbucketClient> {
      const cfg = await readConfig()
      if (!cfg.baseUrl || !cfg.token) {
        throw new BitbucketError(
          'Bitbucket is not configured yet. Open Settings to enter your server URL and HTTP Access Token.',
          0,
          'invalid_params'
        )
      }
      const key = `${cfg.baseUrl}::${cfg.token}`
      if (cachedClient && cachedClientKey === key) return cachedClient
      cachedClient = new BitbucketClient({ baseUrl: cfg.baseUrl, token: cfg.token }, fetchImpl)
      cachedClientKey = key
      return cachedClient
    }

    async function getJiraClient(): Promise<JiraClient> {
      const cfg = await readConfig()
      if (!cfg.jiraBaseUrl || !cfg.jiraToken) {
        throw new JiraError(
          'Jira is not configured yet. Open Settings to enter your Jira Server URL and Personal Access Token.',
          0,
          'invalid_params'
        )
      }
      return new JiraClient({ baseUrl: cfg.jiraBaseUrl, token: cfg.jiraToken }, fetchImpl)
    }

    async function resolveLinkedJiraIssues(
      pr: BitbucketPullRequest,
      cfg: PluginConfigState
    ): Promise<JiraIssueSummary[]> {
      if (!cfg.jiraConfigured) return []
      const keys = extractJiraKeys(`${pr.fromBranch} ${pr.title}`).slice(0, 5)
      if (keys.length === 0) return []
      try {
        const jira = await getJiraClient()
        const resolved = await Promise.all(keys.map((k) => jira.getIssueSummary(k)))
        return resolved.filter((item): item is JiraIssueSummary => item !== null)
      } catch {
        return []
      }
    }

    async function resolveRepoForPath(
      repoPath: string | null | undefined,
      baseUrl: string
    ): Promise<RepoCoords | null> {
      if (!repoPath) return null
      const remoteUrl = await detectRemote(repoPath)
      if (!remoteUrl) return null
      const parsed = parseBitbucketRemote(remoteUrl, baseUrl || undefined)
      if (!parsed) return null
      return {
        projectKey: parsed.projectKey,
        repoSlug: parsed.repoSlug,
        source: 'git-remote'
      }
    }

    async function resolveActiveWorkspaceContext(cfg: PluginConfigState): Promise<{
      workspaceId: string | null
      workspaceName: string | null
      branch: string | null
      repo: RepoCoords | null
    }> {
      const focused = await orca.host.call('workspace.readContext').catch(() => null)
      let workspacePath: string | null = null
      let workspaceId = focused?.workspaceId ?? null
      let branch = focused?.branch?.trim() || null
      const workspaceName = focused?.displayName ?? null

      if (focused) {
        const listed = await orca.host.call('workspace.list').catch(() => null)
        if (listed) {
          const match =
            (workspaceId
              ? listed.workspaces.find((w) => w.id === workspaceId)
              : undefined) ??
            listed.workspaces.find(
              (w) => w.branch === branch && w.name === focused.displayName
            ) ??
            (branch ? listed.workspaces.find((w) => w.branch === branch) : undefined)
          if (match) {
            workspaceId = match.id
            workspacePath = match.path
            if (!branch && match.branch) branch = match.branch
          }
        }
      }

      let repo = await resolveRepoForPath(workspacePath, cfg.baseUrl)
      if (!repo && cfg.defaultProject && cfg.defaultRepo) {
        repo = {
          projectKey: cfg.defaultProject,
          repoSlug: cfg.defaultRepo,
          source: 'default-setting'
        }
      }

      return { workspaceId, workspaceName, branch, repo }
    }

    async function findOrcaTargetsForPr(
      pr: BitbucketPullRequest,
      baseUrl: string
    ): Promise<{ existingWorkspaceId: string | null; matchingProjectId: string | null }> {
      const [wsList, projList] = await Promise.all([
        orca.host.call('workspace.list').catch(() => null),
        orca.host.call('project.list').catch(() => null)
      ])

      let existingWorkspaceId: string | null = null
      let matchingProjectId: string | null = null

      if (projList) {
        for (const project of projList.projects) {
          if (project.kind !== 'git') continue
          const coords = await resolveRepoForPath(project.path, baseUrl)
          if (
            coords &&
            coords.projectKey.toLowerCase() === pr.projectKey.toLowerCase() &&
            coords.repoSlug.toLowerCase() === pr.repoSlug.toLowerCase()
          ) {
            matchingProjectId = project.id
            break
          }
        }
      }

      if (wsList) {
        const targetBranch = pr.fromBranch.replace(/^refs\/heads\//, '')
        for (const ws of wsList.workspaces) {
          if (ws.kind !== 'worktree' || !ws.branch) continue
          if (ws.branch !== targetBranch) continue
          if (matchingProjectId && ws.projectId === matchingProjectId) {
            existingWorkspaceId = ws.id
            break
          }
          const coords = await resolveRepoForPath(ws.path, baseUrl)
          if (
            coords &&
            coords.projectKey.toLowerCase() === pr.projectKey.toLowerCase() &&
            coords.repoSlug.toLowerCase() === pr.repoSlug.toLowerCase()
          ) {
            existingWorkspaceId = ws.id
            if (!matchingProjectId && ws.projectId) matchingProjectId = ws.projectId
            break
          }
        }
      }

      return { existingWorkspaceId, matchingProjectId }
    }

    async function checkWatchedPrs(client: BitbucketClient): Promise<void> {
      const watched = await readWatchedPrs()
      const keys = Object.keys(watched)
      if (keys.length === 0) return

      let dirty = false
      for (const key of keys) {
        const prev = watched[key]
        try {
          const pr = await client.getPullRequest(prev.projectKey, prev.repoSlug, prev.prId)
          const builds = pr.fromCommit
            ? await client.getCommitBuilds(prev.projectKey, prev.repoSlug, pr.fromCommit)
            : []
          const buildSummary = summarizeBuilds(builds)
          const approvedCount = pr.reviewers.filter((r) => r.status === 'APPROVED').length
          const needsWorkCount = pr.reviewers.filter((r) => r.status === 'NEEDS_WORK').length

          const changes: string[] = []
          if (prev.state && prev.state !== pr.state) {
            changes.push(`State changed to ${pr.state}`)
          }
          if (prev.buildState && prev.buildState !== buildSummary.state && buildSummary.state !== 'NONE') {
            changes.push(`CI is now ${buildSummary.state}`)
          }
          if (prev.approvedCount !== undefined && approvedCount > prev.approvedCount) {
            changes.push(`Approved (${approvedCount})`)
          }
          if (prev.needsWorkCount !== undefined && needsWorkCount > prev.needsWorkCount) {
            changes.push('Marked Needs Work')
          }
          if (prev.commentCount !== undefined && pr.commentCount > prev.commentCount) {
            changes.push(`${pr.commentCount - prev.commentCount} new comment(s)`)
          }

          if (changes.length > 0) {
            await notify(`Bitbucket PR #${pr.id}: ${pr.title}`, changes.join(' · '))
          }

          if (!pr.open) {
            delete watched[key]
          } else {
            watched[key] = {
              projectKey: prev.projectKey,
              repoSlug: prev.repoSlug,
              prId: prev.prId,
              state: pr.state,
              buildState: buildSummary.state,
              approvedCount,
              needsWorkCount,
              commentCount: pr.commentCount
            }
          }
          dirty = true
        } catch {
          // Skip transient errors for individual watched PRs.
        }
      }

      if (dirty) await saveWatchedPrs(watched)
    }

    async function updateStatusBar(status: WorkspaceBitbucketStatus): Promise<void> {
      if (!orca.host.has('statusBar.update')) return

      let text = 'Bitbucket'
      let tone: 'neutral' | 'accent' | 'success' | 'warning' | 'danger' = 'neutral'
      let icon: 'branch' | 'check' | 'error' | 'warning' | 'activity' | 'settings' = 'branch'
      let tooltip = 'Bitbucket Pull Requests & CI status'

      if (!status.configured) {
        text = 'Bitbucket: Setup'
        icon = 'settings'
        tooltip = 'Click to configure your self-hosted Bitbucket server'
      } else if (status.error) {
        text = 'Bitbucket: Error'
        tone = 'danger'
        icon = 'error'
        tooltip = status.error
      } else if (status.activePr) {
        const pr = status.activePr
        const builds = status.buildSummary
        const approvedCount = pr.reviewers.filter((r) => r.status === 'APPROVED').length
        const needsWork = pr.reviewers.some((r) => r.status === 'NEEDS_WORK')

        if (builds && builds.state === 'FAILED') {
          text = `BB #${pr.id} · CI Failed`
          tone = 'danger'
          icon = 'error'
        } else if (builds && builds.state === 'INPROGRESS') {
          text = `BB #${pr.id} · Building`
          tone = 'warning'
          icon = 'activity'
        } else if (needsWork) {
          text = `BB #${pr.id} · Needs Work`
          tone = 'warning'
          icon = 'warning'
        } else if (
          approvedCount > 0 &&
          (!builds || builds.state === 'SUCCESSFUL' || builds.state === 'NONE')
        ) {
          text = `BB #${pr.id} · Approved (${approvedCount})`
          tone = 'success'
          icon = 'check'
        } else {
          text = `BB #${pr.id} · Open`
          tone = 'accent'
          icon = 'branch'
        }
        tooltip = `#${pr.id} ${pr.title} (${pr.fromBranch} -> ${pr.toBranch})`
      } else if (status.pendingReviewCount > 0) {
        text = `BB · ${status.pendingReviewCount} to review`
        tone = 'accent'
        icon = 'branch'
        tooltip = `${status.pendingReviewCount} Bitbucket pull request(s) awaiting your review`
      } else if (status.repo) {
        text = `BB · ${status.repo.projectKey}/${status.repo.repoSlug}`
        tone = 'neutral'
        tooltip = status.branch
          ? `No open PR for ${status.branch}`
          : `Connected to ${status.repo.projectKey}/${status.repo.repoSlug}`
      }

      await orca.host
        .call('statusBar.update', {
          id: STATUS_BAR_ID,
          text,
          tone,
          icon,
          tooltip,
          visible: true
        })
        .catch(() => {
          // Status bar is desktop-only; ignore when unavailable.
        })
    }

    async function computeWorkspaceStatus(): Promise<WorkspaceBitbucketStatus> {
      const cfg = await readConfig()
      const ctx = await resolveActiveWorkspaceContext(cfg)

      if (!cfg.configured) {
        const status: WorkspaceBitbucketStatus = {
          configured: false,
          workspaceId: ctx.workspaceId,
          workspaceName: ctx.workspaceName,
          branch: ctx.branch,
          repo: ctx.repo,
          activePr: null,
          activeBuilds: [],
          buildSummary: null,
          pendingReviewCount: 0,
          error: null,
          updatedAt: now()
        }
        lastStatus = status
        await updateStatusBar(status)
        orca.panels.post('status.updated', status)
        return status
      }

      try {
        const client = await getClient()
        const [activePr, reviewPrs] = await Promise.all([
          ctx.repo && ctx.branch
            ? client
                .findPullRequestForBranch(ctx.repo.projectKey, ctx.repo.repoSlug, ctx.branch)
                .catch(() => null)
            : Promise.resolve(null),
          client
            .listDashboardPullRequests({ state: 'OPEN', role: 'REVIEWER', limit: 25 })
            .catch(() => [])
        ])

        let activeBuilds: BitbucketBuild[] = []
        let buildSummary = null
        if (activePr && activePr.fromCommit) {
          activeBuilds = await client.getCommitBuilds(
            activePr.projectKey,
            activePr.repoSlug,
            activePr.fromCommit
          )
          buildSummary = summarizeBuilds(activeBuilds)
          activePr.buildSummary = buildSummary
        }

        const pendingReviewCount = reviewPrs.filter((pr) => pr.myReviewStatus !== 'APPROVED').length

        // Check any watched PRs for CI/review/comment/merge notifications
        await checkWatchedPrs(client)

        const status: WorkspaceBitbucketStatus = {
          configured: true,
          workspaceId: ctx.workspaceId,
          workspaceName: ctx.workspaceName,
          branch: ctx.branch,
          repo: ctx.repo,
          activePr,
          activeBuilds,
          buildSummary,
          pendingReviewCount,
          error: null,
          updatedAt: now()
        }
        lastStatus = status
        await updateStatusBar(status)
        orca.panels.post('status.updated', status)
        return status
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        const status: WorkspaceBitbucketStatus = {
          configured: true,
          workspaceId: ctx.workspaceId,
          workspaceName: ctx.workspaceName,
          branch: ctx.branch,
          repo: ctx.repo,
          activePr: null,
          activeBuilds: [],
          buildSummary: null,
          pendingReviewCount: 0,
          error: message,
          updatedAt: now()
        }
        lastStatus = status
        await updateStatusBar(status)
        orca.panels.post('status.updated', status)
        return status
      }
    }

    function refreshStatus(): Promise<WorkspaceBitbucketStatus> {
      if (refreshInFlight) return refreshInFlight
      refreshInFlight = computeWorkspaceStatus().finally(() => {
        refreshInFlight = null
      })
      return refreshInFlight
    }

    async function resetPollTimer(): Promise<void> {
      if (pollTimer) {
        clearInterval(pollTimer)
        pollTimer = null
      }
      if (!enablePolling) return
      const cfg = await readConfig()
      if (!cfg.configured || cfg.pollIntervalSeconds <= 0) return
      const seconds = Math.max(MIN_POLL_SECONDS, cfg.pollIntervalSeconds)
      pollTimer = setInterval(() => {
        void refreshStatus()
      }, seconds * 1000)
    }

    // --- Panel Request Handlers ---

    disposables.push(
      orca.panels.handle('config.get', async () => publicConfig(await readConfig()))
    )

    disposables.push(
      orca.panels.handle('config.save', async (input) => {
        const normalizedUrl = input.baseUrl.trim() ? normalizeBaseUrl(input.baseUrl) : ''
        if (input.baseUrl.trim() && !normalizedUrl) {
          throw toHostError(
            new BitbucketError(
              'Enter a valid http:// or https:// Bitbucket Server URL.',
              0,
              'invalid_params'
            )
          )
        }

        const jiraRaw = input.jiraBaseUrl !== undefined ? input.jiraBaseUrl.trim() : undefined
        const normalizedJiraUrl = jiraRaw ? normalizeBaseUrl(jiraRaw) : ''
        if (jiraRaw && !normalizedJiraUrl) {
          throw toHostError(
            new JiraError(
              'Enter a valid http:// or https:// Jira Server URL.',
              0,
              'invalid_params'
            )
          )
        }

        await orca.settings.set('baseUrl', normalizedUrl)
        if (input.defaultProject !== undefined) {
          await orca.settings.set('defaultProject', input.defaultProject.trim().toUpperCase())
        }
        if (input.defaultRepo !== undefined) {
          await orca.settings.set('defaultRepo', input.defaultRepo.trim())
        }
        if (input.jiraBaseUrl !== undefined) {
          await orca.settings.set('jiraBaseUrl', normalizedJiraUrl)
        }
        if (input.jiraProjectKey !== undefined) {
          await orca.settings.set('jiraProjectKey', input.jiraProjectKey.trim().toUpperCase())
        }
        if (input.specsProject !== undefined) {
          await orca.settings.set('specsProject', input.specsProject.trim().toUpperCase())
        }
        if (input.specsRepo !== undefined) {
          await orca.settings.set('specsRepo', input.specsRepo.trim())
        }
        if (input.defaultAgent !== undefined) {
          await orca.settings.set('defaultAgent', input.defaultAgent.trim() || 'claude')
        }
        if (input.pollIntervalSeconds !== undefined) {
          const clamped =
            input.pollIntervalSeconds <= 0
              ? 0
              : Math.max(MIN_POLL_SECONDS, Math.round(input.pollIntervalSeconds))
          await orca.settings.set('pollIntervalSeconds', clamped)
        }
        if (input.shareCredentialsWithAgents !== undefined) {
          await orca.settings.set(
            'shareCredentialsWithAgents',
            Boolean(input.shareCredentialsWithAgents)
          )
        }

        if (input.clearToken) {
          await orca.secrets.delete(TOKEN_SECRET_KEY)
        } else if (input.token && input.token.trim()) {
          await orca.secrets.set(TOKEN_SECRET_KEY, input.token.trim())
        }

        if (input.clearJiraToken) {
          await orca.secrets.delete(JIRA_TOKEN_SECRET_KEY)
        } else if (input.jiraToken && input.jiraToken.trim()) {
          await orca.secrets.set(JIRA_TOKEN_SECRET_KEY, input.jiraToken.trim())
        }

        cachedClient = null
        cachedClientKey = ''

        const updated = await readConfig()
        let serverInfo = null
        let jiraInfo: JiraServerInfo | null = null
        let error: string | null = null

        if (input.testConnection) {
          const errors: string[] = []
          if (updated.configured) {
            try {
              const client = await getClient()
              serverInfo = await client.testConnection()
            } catch (err) {
              errors.push(`Bitbucket: ${err instanceof Error ? err.message : String(err)}`)
            }
          }
          if (updated.jiraConfigured) {
            try {
              const jira = await getJiraClient()
              jiraInfo = await jira.testConnection()
            } catch (err) {
              errors.push(`Jira: ${err instanceof Error ? err.message : String(err)}`)
            }
          }
          if (errors.length > 0) error = errors.join(' | ')
        }

        await resetPollTimer()
        void refreshStatus()

        return {
          config: publicConfig(updated),
          serverInfo,
          jiraInfo,
          error
        }
      })
    )

    disposables.push(
      orca.panels.handle('config.test', async () => {
        try {
          const client = await getClient()
          const serverInfo = await client.testConnection()
          return { ok: true, serverInfo, error: null }
        } catch (err) {
          return {
            ok: false,
            serverInfo: null,
            error: err instanceof Error ? err.message : String(err)
          }
        }
      })
    )

    disposables.push(
      orca.panels.handle('jira.test', async () => {
        try {
          const jira = await getJiraClient()
          const jiraInfo = await jira.testConnection()
          return { ok: true, jiraInfo, error: null }
        } catch (err) {
          return {
            ok: false,
            jiraInfo: null,
            error: err instanceof Error ? err.message : String(err)
          }
        }
      })
    )

    disposables.push(
      orca.panels.handle('workspace.status', async (input) => {
        if (!input?.refresh && lastStatus) return lastStatus
        return refreshStatus()
      })
    )

    disposables.push(
      orca.panels.handle('pr.list', async (input) => {
        try {
          const client = await getClient()
          const cfg = await readConfig()
          let resolvedRepo: RepoCoords | null = null

          if (input.projectKey && input.repoSlug) {
            resolvedRepo = {
              projectKey: input.projectKey.trim(),
              repoSlug: input.repoSlug.trim(),
              source: 'default-setting'
            }
          } else {
            const ctx = await resolveActiveWorkspaceContext(cfg)
            resolvedRepo = ctx.repo
          }

          let prs: BitbucketPullRequest[]
          if (input.scope === 'repo') {
            if (!resolvedRepo) {
              return { prs: [], resolvedRepo: null }
            }
            prs = await client.listRepoPullRequests(
              resolvedRepo.projectKey,
              resolvedRepo.repoSlug,
              { state: input.state, limit: 50 }
            )
          } else if (input.scope === 'reviewing') {
            prs = await client.listDashboardPullRequests({
              state: input.state,
              role: 'REVIEWER',
              limit: 50
            })
          } else if (input.scope === 'authored') {
            prs = await client.listDashboardPullRequests({
              state: input.state,
              role: 'AUTHOR',
              limit: 50
            })
          } else {
            prs = await client.listDashboardPullRequests({
              state: input.state,
              limit: 50
            })
          }

          const openSubset = prs.filter((p) => p.open && p.fromCommit).slice(0, 10)
          await Promise.all(
            openSubset.map(async (pr) => {
              const builds = await client.getCommitBuilds(pr.projectKey, pr.repoSlug, pr.fromCommit)
              pr.buildSummary = summarizeBuilds(builds)
            })
          )

          return { prs, resolvedRepo }
        } catch (err) {
          throw toHostError(err)
        }
      })
    )

    disposables.push(
      orca.panels.handle(
        'pr.detail',
        async ({ projectKey, repoSlug, prId }): Promise<PrDetailPayload> => {
          try {
            const [client, cfg, watched] = await Promise.all([
              getClient(),
              readConfig(),
              readWatchedPrs()
            ])
            const pr = await client.getPullRequest(projectKey, repoSlug, prId)
            const [builds, comments, changes, mergeStatus, targets, linkedJiraIssues] =
              await Promise.all([
                pr.fromCommit
                  ? client.getCommitBuilds(projectKey, repoSlug, pr.fromCommit)
                  : Promise.resolve([]),
                client.getPullRequestComments(projectKey, repoSlug, prId),
                client.getPullRequestChanges(projectKey, repoSlug, prId),
                pr.open
                  ? client.getMergeStatus(projectKey, repoSlug, prId).catch(() => null)
                  : Promise.resolve(null),
                findOrcaTargetsForPr(pr, cfg.baseUrl),
                resolveLinkedJiraIssues(pr, cfg)
              ])
            const buildSummary = summarizeBuilds(builds)
            pr.buildSummary = buildSummary
            return {
              pr,
              builds,
              buildSummary,
              comments,
              changes,
              mergeStatus,
              linkedJiraIssues,
              watching: Boolean(watched[prKey(projectKey, repoSlug, prId)]),
              existingWorkspaceId: targets.existingWorkspaceId,
              matchingProjectId: targets.matchingProjectId
            }
          } catch (err) {
            throw toHostError(err)
          }
        }
      )
    )

    disposables.push(
      orca.panels.handle('pr.diff', async ({ projectKey, repoSlug, prId, filePath }) => {
        try {
          const client = await getClient()
          const diff = await client.getPullRequestFileDiff(projectKey, repoSlug, prId, filePath)
          return { diff }
        } catch (err) {
          throw toHostError(err)
        }
      })
    )

    disposables.push(
      orca.panels.handle('pr.review', async ({ projectKey, repoSlug, prId, status }) => {
        try {
          const client = await getClient()
          await client.setReviewerStatus(projectKey, repoSlug, prId, status)
          const pr = await client.getPullRequest(projectKey, repoSlug, prId)
          void refreshStatus()
          return { pr }
        } catch (err) {
          throw toHostError(err)
        }
      })
    )

    disposables.push(
      orca.panels.handle(
        'pr.comment',
        async ({ projectKey, repoSlug, prId, text, parentId, path, line, lineType }) => {
          try {
            const client = await getClient()
            await client.addComment(projectKey, repoSlug, prId, text, {
              parentId,
              path,
              line,
              lineType
            })
            const comments = await client.getPullRequestComments(projectKey, repoSlug, prId)
            return { comments }
          } catch (err) {
            throw toHostError(err)
          }
        }
      )
    )

    disposables.push(
      orca.panels.handle(
        'pr.update',
        async ({ projectKey, repoSlug, prId, version, title, description }) => {
          try {
            const client = await getClient()
            const pr = await client.updatePullRequest(projectKey, repoSlug, prId, {
              version,
              title,
              description
            })
            void refreshStatus()
            return { pr }
          } catch (err) {
            throw toHostError(err)
          }
        }
      )
    )

    disposables.push(
      orca.panels.handle('pr.decline', async ({ projectKey, repoSlug, prId, version }) => {
        try {
          const client = await getClient()
          const pr = await client.declinePullRequest(projectKey, repoSlug, prId, version)
          void refreshStatus()
          return { pr }
        } catch (err) {
          throw toHostError(err)
        }
      })
    )

    disposables.push(
      orca.panels.handle('pr.reopen', async ({ projectKey, repoSlug, prId, version }) => {
        try {
          const client = await getClient()
          const pr = await client.reopenPullRequest(projectKey, repoSlug, prId, version)
          void refreshStatus()
          return { pr }
        } catch (err) {
          throw toHostError(err)
        }
      })
    )

    disposables.push(
      orca.panels.handle(
        'pr.merge',
        async ({ projectKey, repoSlug, prId, version, strategyId, message }) => {
          try {
            const client = await getClient()
            const pr = await client.mergePullRequest(projectKey, repoSlug, prId, version, {
              strategyId,
              message
            })
            void refreshStatus()
            return { pr }
          } catch (err) {
            throw toHostError(err)
          }
        }
      )
    )

    disposables.push(
      orca.panels.handle('pr.watch', async ({ projectKey, repoSlug, prId, watching }) => {
        try {
          const map = await readWatchedPrs()
          const key = prKey(projectKey, repoSlug, prId)
          if (!watching) {
            delete map[key]
            await saveWatchedPrs(map)
            return { watching: false }
          }
          const client = await getClient()
          const pr = await client.getPullRequest(projectKey, repoSlug, prId)
          const builds = pr.fromCommit
            ? await client.getCommitBuilds(projectKey, repoSlug, pr.fromCommit)
            : []
          const summary = summarizeBuilds(builds)
          map[key] = {
            projectKey,
            repoSlug,
            prId,
            state: pr.state,
            buildState: summary.state,
            approvedCount: pr.reviewers.filter((r) => r.status === 'APPROVED').length,
            needsWorkCount: pr.reviewers.filter((r) => r.status === 'NEEDS_WORK').length,
            commentCount: pr.commentCount
          }
          await saveWatchedPrs(map)
          return { watching: true }
        } catch (err) {
          throw toHostError(err)
        }
      })
    )

    disposables.push(
      orca.panels.handle('pr.branches', async ({ projectKey, repoSlug }) => {
        try {
          const client = await getClient()
          const [branches, defaultBranchObj] = await Promise.all([
            client.listBranches(projectKey, repoSlug),
            client.getDefaultBranch(projectKey, repoSlug)
          ])
          const defaultBranch =
            defaultBranchObj?.displayId ??
            branches.find((b) => b.isDefault)?.displayId ??
            branches[0]?.displayId ??
            null
          return { branches, defaultBranch }
        } catch (err) {
          throw toHostError(err)
        }
      })
    )

    disposables.push(
      orca.panels.handle('pr.create', async (input) => {
        try {
          const client = await getClient()
          const pr = await client.createPullRequest(input.projectKey, input.repoSlug, {
            title: input.title,
            description: input.description,
            fromBranch: input.fromBranch,
            toBranch: input.toBranch,
            reviewers: input.reviewers
          })
          void refreshStatus()
          return { pr }
        } catch (err) {
          throw toHostError(err)
        }
      })
    )

    disposables.push(
      orca.panels.handle('pr.openWorktree', async ({ projectKey, repoSlug, prId, mode }) => {
        try {
          const [client, cfg] = await Promise.all([getClient(), readConfig()])
          const pr = await client.getPullRequest(projectKey, repoSlug, prId)
          const targets = await findOrcaTargetsForPr(pr, cfg.baseUrl)

          let prompt: string | undefined
          if (mode !== 'open') {
            const [builds, comments, changes] = await Promise.all([
              pr.fromCommit
                ? client.getCommitBuilds(projectKey, repoSlug, pr.fromCommit)
                : Promise.resolve([]),
              client.getPullRequestComments(projectKey, repoSlug, prId).catch(() => []),
              client.getPullRequestChanges(projectKey, repoSlug, prId).catch(() => [])
            ])
            prompt = buildAgentPrompt(mode, pr, builds, comments, changes)
          }

          if (targets.existingWorkspaceId) {
            await orca.host.call('workspace.open', { workspaceId: targets.existingWorkspaceId })
            if (mode !== 'open') {
              const launched = await orca.host.call('agent.launch', {
                workspaceId: targets.existingWorkspaceId,
                agent: cfg.defaultAgent,
                prompt
              })
              return {
                workspaceId: targets.existingWorkspaceId,
                terminalId: launched.terminalId,
                created: false,
                message: `Opened worktree and launched ${cfg.defaultAgent} for PR #${pr.id}.`
              }
            }
            return {
              workspaceId: targets.existingWorkspaceId,
              terminalId: null,
              created: false,
              message: `Switched to existing worktree for ${pr.fromBranch}.`
            }
          }

          if (!targets.matchingProjectId) {
            throw new BitbucketError(
              `Repository ${projectKey}/${repoSlug} is not added as a Git project in Orca yet. Clone/add it to Orca first to create worktrees.`,
              0,
              'unavailable'
            )
          }

          const created = await orca.host.call('workspace.create', {
            projectId: targets.matchingProjectId,
            name: makePrWorktreeName(pr.id, pr.fromBranch),
            baseBranch: pr.fromBranch,
            open: true,
            ...(mode !== 'open' ? { agent: cfg.defaultAgent, prompt } : {})
          })

          return {
            workspaceId: created.workspaceId,
            terminalId: created.terminalId ?? null,
            created: true,
            message:
              mode === 'open'
                ? `Created worktree for PR #${pr.id} (${pr.fromBranch}).`
                : `Created worktree and launched ${cfg.defaultAgent} for PR #${pr.id}.`
          }
        } catch (err) {
          throw toHostError(err)
        }
      })
    )

    // --- Commands ---

    disposables.push(
      orca.commands.register('bitbucket.refresh', async () => {
        const status = await refreshStatus()
        if (!status.configured) return 'Bitbucket is not configured yet.'
        if (status.error) return `Bitbucket refresh failed: ${status.error}`
        if (status.activePr) return `Active PR #${status.activePr.id}: ${status.activePr.title}`
        return `Bitbucket synced (${status.pendingReviewCount} PRs awaiting review).`
      })
    )

    disposables.push(
      orca.commands.register('bitbucket.testConnection', async () => {
        try {
          const client = await getClient()
          const info = await client.testConnection()
          const userLabel = info.currentUser ? ` as ${info.currentUser.displayName}` : ''
          return `Connected to ${info.displayName} ${info.version}${userLabel}.`
        } catch (err) {
          return `Connection failed: ${err instanceof Error ? err.message : String(err)}`
        }
      })
    )

    // --- Hooks (inject saved Bitbucket & Jira env into launched Orca agents/bots) ---

    disposables.push(
      orca.hooks.on('agent.launch.before', async (event, next) => {
        const cfg = await readConfig()
        if (!cfg.shareCredentialsWithAgents) return next()

        const extraEnv: Record<string, string> = {}
        if (cfg.baseUrl && !event.env.BITBUCKET_URL) extraEnv.BITBUCKET_URL = cfg.baseUrl
        if (cfg.token && !event.env.BITBUCKET_TOKEN) extraEnv.BITBUCKET_TOKEN = cfg.token
        if (cfg.defaultProject && !event.env.BITBUCKET_DEFAULT_PROJECT) {
          extraEnv.BITBUCKET_DEFAULT_PROJECT = cfg.defaultProject
        }
        if (cfg.defaultRepo && !event.env.BITBUCKET_DEFAULT_REPO) {
          extraEnv.BITBUCKET_DEFAULT_REPO = cfg.defaultRepo
        }
        if (cfg.jiraBaseUrl && !event.env.JIRA_URL) extraEnv.JIRA_URL = cfg.jiraBaseUrl
        if (cfg.jiraToken && !event.env.JIRA_TOKEN) extraEnv.JIRA_TOKEN = cfg.jiraToken
        if (cfg.jiraProjectKey && !event.env.JIRA_PROJECT_KEY) {
          extraEnv.JIRA_PROJECT_KEY = cfg.jiraProjectKey
        }
        if (cfg.specsProject && !event.env.SPECS_PROJECT) extraEnv.SPECS_PROJECT = cfg.specsProject
        if (cfg.specsRepo && !event.env.SPECS_REPO) extraEnv.SPECS_REPO = cfg.specsRepo

        if (Object.keys(extraEnv).length === 0) return next()
        return next({
          ...event,
          env: {
            ...event.env,
            ...extraEnv
          }
        })
      })
    )

    // --- Orca Events ---

    disposables.push(
      orca.events.on('workspace.changed', () => {
        void refreshStatus()
      })
    )
    disposables.push(
      orca.events.on('workspace.created', () => {
        void refreshStatus()
      })
    )
    disposables.push(
      orca.events.on('workspace.removed', () => {
        void refreshStatus()
      })
    )
    disposables.push(
      orca.settings.onDidChange(() => {
        cachedClient = null
        cachedClientKey = ''
        void resetPollTimer()
        void refreshStatus()
      })
    )

    activeStop = () => {
      if (pollTimer) {
        clearInterval(pollTimer)
        pollTimer = null
      }
      for (const d of disposables) d.dispose()
      disposables.length = 0
    }

    void resetPollTimer()
    void refreshStatus()
  }
}

const activate = createBitbucketWorker()
export default activate

export function deactivate(): void {
  if (activeStop) {
    activeStop()
    activeStop = null
  }
}
