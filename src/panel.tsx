import {
  atom,
  Badge,
  Box,
  Button,
  Callout,
  Code,
  CodeView,
  EmptyState,
  Field,
  Heading,
  IconButton,
  Input,
  Markdown,
  plugin,
  read,
  RelativeTime,
  Row,
  Select,
  Separator,
  set,
  shell,
  Skeleton,
  Stack,
  Switch,
  Tab,
  Tabs,
  Text,
  Textarea,
  type PanelContext,
  type Tone
} from 'orca'
import type {
  BitbucketBranch,
  BitbucketBuild,
  BitbucketChangedFile,
  BitbucketComment,
  BitbucketPullRequest,
  BitbucketServerInfo,
  BuildSummary,
  MergeStrategyId,
  PullRequestState,
  ReviewStatus
} from './bitbucket.ts'
import type { JiraServerInfo } from './jira.ts'
import type {
  PluginConfigState,
  PrDetailPayload,
  PrListScope,
  PrWorktreeMode,
  RepoCoords,
  WorkspaceBitbucketStatus
} from './protocol.ts'

// --- Panel State Atoms ---

const activeTab = atom<string>('tab', 'prs', { persist: 'plugin' })
const prScope = atom<PrListScope>('prScope', 'repo', { persist: 'plugin' })
const prState = atom<PullRequestState | 'ALL'>('prState', 'OPEN', { persist: 'plugin' })
const searchQuery = atom<string>('')

const configAtom = atom<PluginConfigState | null>(null)
const workspaceStatusAtom = atom<WorkspaceBitbucketStatus | null>(null)

const prListAtom = atom<BitbucketPullRequest[]>([])
const prListRepoAtom = atom<RepoCoords | null>(null)
const prListLoadingAtom = atom<boolean>(false)
const prListErrorAtom = atom<string | null>(null)

const selectedPrKeyAtom = atom<{ projectKey: string; repoSlug: string; prId: number } | null>(null)
const detailAtom = atom<PrDetailPayload | null>(null)
const detailLoadingAtom = atom<boolean>(false)
const detailTabAtom = atom<string>('overview')
const actionBusyAtom = atom<boolean>(false)

// Merge / Decline / Edit PR state
const confirmMergeAtom = atom<boolean>(false)
const mergeStrategyAtom = atom<MergeStrategyId>('default')
const mergeMessageAtom = atom<string>('')
const confirmDeclineAtom = atom<boolean>(false)
const editingPrAtom = atom<boolean>(false)
const editTitleAtom = atom<string>('')
const editDescAtom = atom<string>('')

// Diff viewer state
const activeDiffFileAtom = atom<string | null>(null)
const activeDiffContentAtom = atom<string | null>(null)
const diffLoadingAtom = atom<boolean>(false)

// Comments & inline anchor state
const commentDraftAtom = atom<string>('')
const replyToAtom = atom<{ id: number; author: string } | null>(null)
const anchorPathAtom = atom<string>('')
const anchorLineAtom = atom<string>('')

const bannerAtom = atom<{ tone: Tone; text: string } | null>(null)

// Settings form state
const formBaseUrlAtom = atom<string>('')
const formTokenAtom = atom<string>('')
const formDefaultProjectAtom = atom<string>('')
const formDefaultRepoAtom = atom<string>('')
const formJiraBaseUrlAtom = atom<string>('')
const formJiraTokenAtom = atom<string>('')
const formJiraProjectAtom = atom<string>('')
const formSpecsProjectAtom = atom<string>('')
const formSpecsRepoAtom = atom<string>('')
const formDefaultAgentAtom = atom<string>('claude')
const formPollIntervalAtom = atom<string>('60')
const formShareCredsAtom = atom<boolean>(true)
const settingsBusyAtom = atom<boolean>(false)
const connectionInfoAtom = atom<BitbucketServerInfo | null>(null)
const jiraInfoAtom = atom<JiraServerInfo | null>(null)

// Create PR form state
const createProjectAtom = atom<string>('')
const createRepoAtom = atom<string>('')
const createFromBranchAtom = atom<string>('')
const createToBranchAtom = atom<string>('')
const createTitleAtom = atom<string>('')
const createDescAtom = atom<string>('')
const createReviewersAtom = atom<string>('')
const createBranchesAtom = atom<BitbucketBranch[]>([])
const createBranchesLoadingAtom = atom<boolean>(false)
const createBusyAtom = atom<boolean>(false)

const AGENT_OPTIONS = [
  { value: 'claude', label: 'Claude Code' },
  { value: 'codex', label: 'Codex' },
  { value: 'antigravity', label: 'Antigravity' },
  { value: 'cursor', label: 'Cursor' },
  { value: 'opencode', label: 'OpenCode' },
  { value: 'copilot', label: 'GitHub Copilot' },
  { value: 'kiro', label: 'Kiro' },
  { value: 'pi', label: 'Pi' }
] as const

const SCOPE_OPTIONS = [
  { value: 'repo', label: 'Current Repo' },
  { value: 'reviewing', label: 'Reviewing' },
  { value: 'authored', label: 'Authored by Me' },
  { value: 'dashboard', label: 'All Dashboard' }
] as const

const STATE_OPTIONS = [
  { value: 'OPEN', label: 'Open' },
  { value: 'MERGED', label: 'Merged' },
  { value: 'DECLINED', label: 'Declined' },
  { value: 'ALL', label: 'All States' }
] as const

const MERGE_STRATEGY_OPTIONS = [
  { value: 'default', label: 'Repository default' },
  { value: 'merge-commit', label: 'Merge commit' },
  { value: 'squash', label: 'Squash' },
  { value: 'fast-forward', label: 'Fast-forward' },
  { value: 'rebase-no-ff', label: 'Rebase + merge' }
] as const

// --- Helpers ---

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

function buildTone(summary?: BuildSummary | null): Tone {
  if (!summary || summary.state === 'NONE') return 'neutral'
  if (summary.state === 'SUCCESSFUL') return 'success'
  if (summary.state === 'FAILED') return 'danger'
  return 'warning'
}

function buildLabel(summary?: BuildSummary | null): string {
  if (!summary || summary.total === 0) return 'No CI'
  if (summary.state === 'FAILED') return `CI Failed (${summary.failed}/${summary.total})`
  if (summary.state === 'INPROGRESS') return `CI Running (${summary.inProgress}/${summary.total})`
  if (summary.state === 'SUCCESSFUL') return `CI Passed (${summary.successful}/${summary.total})`
  return `${summary.total} checks`
}

function reviewTone(status: ReviewStatus): Tone {
  if (status === 'APPROVED') return 'success'
  if (status === 'NEEDS_WORK') return 'warning'
  return 'neutral'
}

function reviewLabel(status: ReviewStatus): string {
  if (status === 'APPROVED') return 'Approved'
  if (status === 'NEEDS_WORK') return 'Needs Work'
  return 'Pending'
}

function prStateTone(state: PullRequestState): Tone {
  if (state === 'MERGED') return 'success'
  if (state === 'DECLINED') return 'danger'
  return 'accent'
}

function fileChangeTone(type: BitbucketChangedFile['type']): Tone {
  if (type === 'ADD') return 'success'
  if (type === 'DELETE') return 'danger'
  if (type === 'MODIFY') return 'accent'
  return 'warning'
}

function singleBuildTone(state: BitbucketBuild['state']): Tone {
  if (state === 'SUCCESSFUL') return 'success'
  if (state === 'FAILED' || state === 'CANCELLED') return 'danger'
  if (state === 'INPROGRESS') return 'warning'
  return 'neutral'
}

function syncSettingsForm(cfg: PluginConfigState): void {
  set(formBaseUrlAtom, cfg.baseUrl)
  set(formDefaultProjectAtom, cfg.defaultProject)
  set(formDefaultRepoAtom, cfg.defaultRepo)
  set(formJiraBaseUrlAtom, cfg.jiraBaseUrl)
  set(formJiraProjectAtom, cfg.jiraProjectKey)
  set(formSpecsProjectAtom, cfg.specsProject)
  set(formSpecsRepoAtom, cfg.specsRepo)
  set(formDefaultAgentAtom, cfg.defaultAgent || 'claude')
  set(formPollIntervalAtom, String(cfg.pollIntervalSeconds))
  set(formShareCredsAtom, cfg.shareCredentialsWithAgents)
}

function syncCreateDefaults(status: WorkspaceBitbucketStatus | null): void {
  if (!status) return
  if (status.repo) {
    if (!read(createProjectAtom)) set(createProjectAtom, status.repo.projectKey)
    if (!read(createRepoAtom)) set(createRepoAtom, status.repo.repoSlug)
  }
  if (status.branch && !read(createFromBranchAtom)) {
    set(createFromBranchAtom, status.branch)
  }
}

// --- Worker Actions ---

async function loadPullRequests(): Promise<void> {
  const cfg = read(configAtom)
  if (!cfg?.configured) return
  set(prListLoadingAtom, true)
  set(prListErrorAtom, null)
  try {
    const res = await plugin.request('pr.list', {
      scope: read(prScope),
      state: read(prState)
    })
    set(prListAtom, res.prs)
    set(prListRepoAtom, res.resolvedRepo)
  } catch (err) {
    set(prListErrorAtom, errorText(err))
  } finally {
    set(prListLoadingAtom, false)
  }
}

async function refreshAll(): Promise<void> {
  set(bannerAtom, null)
  try {
    const status = await plugin.request('workspace.status', { refresh: true })
    set(workspaceStatusAtom, status)
    syncCreateDefaults(status)
    if (status.configured) {
      await loadPullRequests()
    }
    const selected = read(selectedPrKeyAtom)
    if (selected) {
      await loadPrDetail(selected.projectKey, selected.repoSlug, selected.prId)
    }
  } catch (err) {
    set(bannerAtom, { tone: 'danger', text: errorText(err) })
  }
}

async function loadPrDetail(projectKey: string, repoSlug: string, prId: number): Promise<void> {
  set(selectedPrKeyAtom, { projectKey, repoSlug, prId })
  set(detailLoadingAtom, true)
  set(confirmMergeAtom, false)
  set(confirmDeclineAtom, false)
  set(editingPrAtom, false)
  set(activeDiffFileAtom, null)
  set(activeDiffContentAtom, null)
  set(bannerAtom, null)
  try {
    const payload = await plugin.request('pr.detail', { projectKey, repoSlug, prId })
    set(detailAtom, payload)
  } catch (err) {
    set(bannerAtom, { tone: 'danger', text: errorText(err) })
  } finally {
    set(detailLoadingAtom, false)
  }
}

function closePrDetail(): void {
  set(selectedPrKeyAtom, null)
  set(detailAtom, null)
  set(detailTabAtom, 'overview')
  set(confirmMergeAtom, false)
  set(confirmDeclineAtom, false)
  set(editingPrAtom, false)
  set(activeDiffFileAtom, null)
  set(activeDiffContentAtom, null)
  set(replyToAtom, null)
  set(anchorPathAtom, '')
  set(anchorLineAtom, '')
  set(commentDraftAtom, '')
}

async function loadFileDiff(filePath: string): Promise<void> {
  const detail = read(detailAtom)
  if (!detail) return
  if (read(activeDiffFileAtom) === filePath && read(activeDiffContentAtom) !== null) {
    set(activeDiffFileAtom, null)
    set(activeDiffContentAtom, null)
    return
  }
  set(activeDiffFileAtom, filePath)
  set(activeDiffContentAtom, null)
  set(diffLoadingAtom, true)
  try {
    const res = await plugin.request('pr.diff', {
      projectKey: detail.pr.projectKey,
      repoSlug: detail.pr.repoSlug,
      prId: detail.pr.id,
      filePath
    })
    set(activeDiffContentAtom, res.diff)
  } catch (err) {
    set(bannerAtom, { tone: 'danger', text: errorText(err) })
    set(activeDiffFileAtom, null)
  } finally {
    set(diffLoadingAtom, false)
  }
}

async function toggleWatchPr(): Promise<void> {
  const detail = read(detailAtom)
  if (!detail) return
  set(actionBusyAtom, true)
  set(bannerAtom, null)
  try {
    const res = await plugin.request('pr.watch', {
      projectKey: detail.pr.projectKey,
      repoSlug: detail.pr.repoSlug,
      prId: detail.pr.id,
      watching: !detail.watching
    })
    set(detailAtom, { ...detail, watching: res.watching })
    set(bannerAtom, {
      tone: res.watching ? 'success' : 'neutral',
      text: res.watching
        ? `Watching PR #${detail.pr.id} — you'll get Orca desktop notifications on CI, review, comment, or merge updates.`
        : `Stopped watching PR #${detail.pr.id}.`
    })
  } catch (err) {
    set(bannerAtom, { tone: 'danger', text: errorText(err) })
  } finally {
    set(actionBusyAtom, false)
  }
}

async function submitReview(status: ReviewStatus): Promise<void> {
  const detail = read(detailAtom)
  if (!detail) return
  set(actionBusyAtom, true)
  set(bannerAtom, null)
  try {
    await plugin.request('pr.review', {
      projectKey: detail.pr.projectKey,
      repoSlug: detail.pr.repoSlug,
      prId: detail.pr.id,
      status
    })
    await loadPrDetail(detail.pr.projectKey, detail.pr.repoSlug, detail.pr.id)
    set(bannerAtom, {
      tone: status === 'APPROVED' ? 'success' : status === 'NEEDS_WORK' ? 'warning' : 'neutral',
      text: `Updated your review on PR #${detail.pr.id} to ${reviewLabel(status)}.`
    })
    void loadPullRequests()
  } catch (err) {
    set(bannerAtom, { tone: 'danger', text: errorText(err) })
  } finally {
    set(actionBusyAtom, false)
  }
}

async function submitComment(): Promise<void> {
  const detail = read(detailAtom)
  const text = read(commentDraftAtom).trim()
  if (!detail || !text) return
  const replyTo = read(replyToAtom)
  const anchorPath = read(anchorPathAtom).trim()
  const anchorLineRaw = read(anchorLineAtom).trim()
  const anchorLine = anchorLineRaw ? Number(anchorLineRaw) : undefined

  set(actionBusyAtom, true)
  set(bannerAtom, null)
  try {
    const res = await plugin.request('pr.comment', {
      projectKey: detail.pr.projectKey,
      repoSlug: detail.pr.repoSlug,
      prId: detail.pr.id,
      text,
      ...(replyTo ? { parentId: replyTo.id } : {}),
      ...(!replyTo && anchorPath ? { path: anchorPath } : {}),
      ...(!replyTo && anchorPath && anchorLine && Number.isFinite(anchorLine)
        ? { line: Math.round(anchorLine) }
        : {})
    })
    set(detailAtom, { ...detail, comments: res.comments })
    set(commentDraftAtom, '')
    set(replyToAtom, null)
    set(anchorPathAtom, '')
    set(anchorLineAtom, '')
    set(bannerAtom, { tone: 'success', text: 'Comment posted.' })
  } catch (err) {
    set(bannerAtom, { tone: 'danger', text: errorText(err) })
  } finally {
    set(actionBusyAtom, false)
  }
}

async function submitPrEdit(): Promise<void> {
  const detail = read(detailAtom)
  if (!detail) return
  set(actionBusyAtom, true)
  set(bannerAtom, null)
  try {
    await plugin.request('pr.update', {
      projectKey: detail.pr.projectKey,
      repoSlug: detail.pr.repoSlug,
      prId: detail.pr.id,
      version: detail.pr.version,
      title: read(editTitleAtom),
      description: read(editDescAtom)
    })
    set(editingPrAtom, false)
    await loadPrDetail(detail.pr.projectKey, detail.pr.repoSlug, detail.pr.id)
    set(bannerAtom, { tone: 'success', text: `Updated PR #${detail.pr.id}.` })
    void loadPullRequests()
  } catch (err) {
    set(bannerAtom, { tone: 'danger', text: errorText(err) })
  } finally {
    set(actionBusyAtom, false)
  }
}

async function submitDecline(): Promise<void> {
  const detail = read(detailAtom)
  if (!detail) return
  set(actionBusyAtom, true)
  set(bannerAtom, null)
  try {
    await plugin.request('pr.decline', {
      projectKey: detail.pr.projectKey,
      repoSlug: detail.pr.repoSlug,
      prId: detail.pr.id,
      version: detail.pr.version
    })
    set(confirmDeclineAtom, false)
    await loadPrDetail(detail.pr.projectKey, detail.pr.repoSlug, detail.pr.id)
    set(bannerAtom, { tone: 'neutral', text: `Declined PR #${detail.pr.id}.` })
    void loadPullRequests()
  } catch (err) {
    set(bannerAtom, { tone: 'danger', text: errorText(err) })
  } finally {
    set(actionBusyAtom, false)
  }
}

async function submitReopen(): Promise<void> {
  const detail = read(detailAtom)
  if (!detail) return
  set(actionBusyAtom, true)
  set(bannerAtom, null)
  try {
    await plugin.request('pr.reopen', {
      projectKey: detail.pr.projectKey,
      repoSlug: detail.pr.repoSlug,
      prId: detail.pr.id,
      version: detail.pr.version
    })
    await loadPrDetail(detail.pr.projectKey, detail.pr.repoSlug, detail.pr.id)
    set(bannerAtom, { tone: 'success', text: `Reopened PR #${detail.pr.id}.` })
    void loadPullRequests()
  } catch (err) {
    set(bannerAtom, { tone: 'danger', text: errorText(err) })
  } finally {
    set(actionBusyAtom, false)
  }
}

async function submitMerge(): Promise<void> {
  const detail = read(detailAtom)
  if (!detail) return
  const strategyId = read(mergeStrategyAtom)
  const message = read(mergeMessageAtom).trim()
  set(actionBusyAtom, true)
  set(bannerAtom, null)
  try {
    await plugin.request('pr.merge', {
      projectKey: detail.pr.projectKey,
      repoSlug: detail.pr.repoSlug,
      prId: detail.pr.id,
      version: detail.pr.version,
      ...(strategyId !== 'default' ? { strategyId } : {}),
      ...(message ? { message } : {})
    })
    set(confirmMergeAtom, false)
    set(mergeMessageAtom, '')
    await loadPrDetail(detail.pr.projectKey, detail.pr.repoSlug, detail.pr.id)
    set(bannerAtom, { tone: 'success', text: `Merged PR #${detail.pr.id}.` })
    void loadPullRequests()
  } catch (err) {
    set(bannerAtom, { tone: 'danger', text: errorText(err) })
  } finally {
    set(actionBusyAtom, false)
  }
}

async function triggerWorktreeAction(
  pr: Pick<BitbucketPullRequest, 'projectKey' | 'repoSlug' | 'id'>,
  mode: PrWorktreeMode
): Promise<void> {
  set(actionBusyAtom, true)
  set(bannerAtom, null)
  try {
    const res = await plugin.request('pr.openWorktree', {
      projectKey: pr.projectKey,
      repoSlug: pr.repoSlug,
      prId: pr.id,
      mode
    })
    set(bannerAtom, { tone: 'success', text: res.message })
    const selected = read(selectedPrKeyAtom)
    if (selected && selected.prId === pr.id) {
      await loadPrDetail(pr.projectKey, pr.repoSlug, pr.id)
    }
  } catch (err) {
    set(bannerAtom, { tone: 'danger', text: errorText(err) })
  } finally {
    set(actionBusyAtom, false)
  }
}

async function loadBranchesForCreate(): Promise<void> {
  const projectKey = read(createProjectAtom).trim()
  const repoSlug = read(createRepoAtom).trim()
  if (!projectKey || !repoSlug) return
  set(createBranchesLoadingAtom, true)
  try {
    const res = await plugin.request('pr.branches', { projectKey, repoSlug })
    set(createBranchesAtom, res.branches)
    if (res.defaultBranch && !read(createToBranchAtom)) {
      set(createToBranchAtom, res.defaultBranch)
    }
  } catch (err) {
    set(bannerAtom, { tone: 'danger', text: errorText(err) })
  } finally {
    set(createBranchesLoadingAtom, false)
  }
}

async function openCreatePrForCurrentBranch(): Promise<void> {
  const status = read(workspaceStatusAtom)
  if (status?.repo) {
    set(createProjectAtom, status.repo.projectKey)
    set(createRepoAtom, status.repo.repoSlug)
  }
  if (status?.branch) {
    set(createFromBranchAtom, status.branch)
    if (!read(createTitleAtom)) {
      const prettyTitle = status.branch
        .replace(/^[^/]+\//, '')
        .replace(/[-_]+/g, ' ')
        .trim()
      if (prettyTitle) {
        set(createTitleAtom, prettyTitle.charAt(0).toUpperCase() + prettyTitle.slice(1))
      }
    }
  }
  set(selectedPrKeyAtom, null)
  set(activeTab, 'create')
  await loadBranchesForCreate()
}

async function submitCreatePr(): Promise<void> {
  const projectKey = read(createProjectAtom).trim().toUpperCase()
  const repoSlug = read(createRepoAtom).trim()
  const fromBranch = read(createFromBranchAtom).trim()
  const toBranch = read(createToBranchAtom).trim()
  const title = read(createTitleAtom).trim()
  const description = read(createDescAtom)
  const reviewers = read(createReviewersAtom)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

  if (!projectKey || !repoSlug || !fromBranch || !toBranch || !title) {
    set(bannerAtom, {
      tone: 'warning',
      text: 'Project key, repository slug, source branch, target branch, and title are required.'
    })
    return
  }

  set(createBusyAtom, true)
  set(bannerAtom, null)
  try {
    const res = await plugin.request('pr.create', {
      projectKey,
      repoSlug,
      title,
      description,
      fromBranch,
      toBranch,
      reviewers
    })
    set(createTitleAtom, '')
    set(createDescAtom, '')
    set(createReviewersAtom, '')
    set(activeTab, 'prs')
    await loadPrDetail(res.pr.projectKey, res.pr.repoSlug, res.pr.id)
    set(bannerAtom, { tone: 'success', text: `Created PR #${res.pr.id}: ${res.pr.title}` })
    void loadPullRequests()
  } catch (err) {
    set(bannerAtom, { tone: 'danger', text: errorText(err) })
  } finally {
    set(createBusyAtom, false)
  }
}

async function saveSettings(testConnection: boolean): Promise<void> {
  set(settingsBusyAtom, true)
  set(bannerAtom, null)
  try {
    const pollNum = Number(read(formPollIntervalAtom))
    const tokenVal = read(formTokenAtom).trim()
    const jiraTokenVal = read(formJiraTokenAtom).trim()
    const res = await plugin.request('config.save', {
      baseUrl: read(formBaseUrlAtom),
      ...(tokenVal ? { token: tokenVal } : {}),
      defaultProject: read(formDefaultProjectAtom),
      defaultRepo: read(formDefaultRepoAtom),
      jiraBaseUrl: read(formJiraBaseUrlAtom),
      ...(jiraTokenVal ? { jiraToken: jiraTokenVal } : {}),
      jiraProjectKey: read(formJiraProjectAtom),
      specsProject: read(formSpecsProjectAtom),
      specsRepo: read(formSpecsRepoAtom),
      defaultAgent: read(formDefaultAgentAtom),
      pollIntervalSeconds: Number.isFinite(pollNum) ? pollNum : 60,
      shareCredentialsWithAgents: read(formShareCredsAtom),
      testConnection
    })
    set(configAtom, res.config)
    set(formTokenAtom, '')
    set(formJiraTokenAtom, '')
    syncSettingsForm(res.config)
    set(connectionInfoAtom, res.serverInfo)
    set(jiraInfoAtom, res.jiraInfo)

    if (res.error) {
      set(bannerAtom, { tone: 'danger', text: res.error })
    } else if (res.serverInfo || res.jiraInfo) {
      const parts: string[] = []
      if (res.serverInfo) {
        const userLabel = res.serverInfo.currentUser
          ? ` as ${res.serverInfo.currentUser.displayName}`
          : ''
        parts.push(`Bitbucket ${res.serverInfo.version}${userLabel}`)
      }
      if (res.jiraInfo) {
        const jiraUser = res.jiraInfo.currentUser
          ? ` as ${res.jiraInfo.currentUser.displayName}`
          : ''
        parts.push(`Jira ${res.jiraInfo.version}${jiraUser}`)
      }
      set(bannerAtom, {
        tone: 'success',
        text: `Connected: ${parts.join(' · ')}.`
      })
      void loadPullRequests()
    } else {
      set(bannerAtom, { tone: 'success', text: 'Settings saved.' })
    }
  } catch (err) {
    set(bannerAtom, { tone: 'danger', text: errorText(err) })
  } finally {
    set(settingsBusyAtom, false)
  }
}

async function clearSavedToken(): Promise<void> {
  set(settingsBusyAtom, true)
  set(bannerAtom, null)
  try {
    const res = await plugin.request('config.save', {
      baseUrl: read(formBaseUrlAtom),
      clearToken: true
    })
    set(configAtom, res.config)
    set(connectionInfoAtom, null)
    set(bannerAtom, { tone: 'neutral', text: 'Saved Bitbucket HTTP Access Token cleared.' })
  } catch (err) {
    set(bannerAtom, { tone: 'danger', text: errorText(err) })
  } finally {
    set(settingsBusyAtom, false)
  }
}

async function clearSavedJiraToken(): Promise<void> {
  set(settingsBusyAtom, true)
  set(bannerAtom, null)
  try {
    const res = await plugin.request('config.save', {
      baseUrl: read(formBaseUrlAtom),
      clearJiraToken: true
    })
    set(configAtom, res.config)
    set(jiraInfoAtom, null)
    set(bannerAtom, { tone: 'neutral', text: 'Saved Jira Personal Access Token cleared.' })
  } catch (err) {
    set(bannerAtom, { tone: 'danger', text: errorText(err) })
  } finally {
    set(settingsBusyAtom, false)
  }
}

async function runConnectionTest(): Promise<void> {
  set(settingsBusyAtom, true)
  set(bannerAtom, null)
  try {
    const res = await plugin.request('config.test')
    if (res.ok && res.serverInfo) {
      set(connectionInfoAtom, res.serverInfo)
      const userLabel = res.serverInfo.currentUser
        ? ` as ${res.serverInfo.currentUser.displayName}`
        : ''
      set(bannerAtom, {
        tone: 'success',
        text: `Connected to ${res.serverInfo.displayName} ${res.serverInfo.version}${userLabel}.`
      })
    } else {
      set(connectionInfoAtom, null)
      set(bannerAtom, { tone: 'danger', text: res.error ?? 'Bitbucket connection test failed.' })
    }
  } catch (err) {
    set(bannerAtom, { tone: 'danger', text: errorText(err) })
  } finally {
    set(settingsBusyAtom, false)
  }
}

async function runJiraTest(): Promise<void> {
  set(settingsBusyAtom, true)
  set(bannerAtom, null)
  try {
    const res = await plugin.request('jira.test')
    if (res.ok && res.jiraInfo) {
      set(jiraInfoAtom, res.jiraInfo)
      const userLabel = res.jiraInfo.currentUser
        ? ` as ${res.jiraInfo.currentUser.displayName}`
        : ''
      set(bannerAtom, {
        tone: 'success',
        text: `Connected to ${res.jiraInfo.serverTitle} ${res.jiraInfo.version}${userLabel}.`
      })
    } else {
      set(jiraInfoAtom, null)
      set(bannerAtom, { tone: 'danger', text: res.error ?? 'Jira connection test failed.' })
    }
  } catch (err) {
    set(bannerAtom, { tone: 'danger', text: errorText(err) })
  } finally {
    set(settingsBusyAtom, false)
  }
}

async function openUrl(url: string): Promise<void> {
  if (!url) return
  try {
    await shell.openExternal(url)
  } catch (err) {
    set(bannerAtom, { tone: 'danger', text: errorText(err) })
  }
}

// --- Panel Setup ---

export function setup(ctx: PanelContext): void {
  // Normalize legacy persisted 'bots' tab value back to 'prs'
  if (read(activeTab) === 'bots') set(activeTab, 'prs')

  ctx.subscriptions.push(
    plugin.on('status.updated', (status) => {
      set(workspaceStatusAtom, status)
      syncCreateDefaults(status)
    })
  )

  void (async () => {
    try {
      const cfg = await plugin.request('config.get')
      set(configAtom, cfg)
      syncSettingsForm(cfg)
      const status = await plugin.request('workspace.status', { refresh: false })
      set(workspaceStatusAtom, status)
      syncCreateDefaults(status)
      if (cfg.configured) {
        await loadPullRequests()
      }
    } catch (err) {
      set(bannerAtom, { tone: 'danger', text: errorText(err) })
    }
  })()
}

// --- Sub-views ---

function CommentItem({ comment, depth = 0 }: { comment: BitbucketComment; depth?: number }) {
  return (
    <Box
      border={depth === 0}
      radius="sm"
      padding="sm"
      gap="xs"
      background={depth === 0 ? 'card' : 'muted'}
    >
      <Row justify="between" align="center" gap="xs">
        <Row gap="xs" align="center" wrap>
          <Text size="xs" weight="semibold">
            {comment.author.displayName}
          </Text>
          {comment.path ? (
            <Code>{comment.line ? `${comment.path}:${comment.line}` : comment.path}</Code>
          ) : null}
          {comment.severity === 'BLOCKER' ? <Badge tone="danger">Task</Badge> : null}
          {comment.state === 'RESOLVED' ? <Badge tone="success">Resolved</Badge> : null}
        </Row>
        {comment.createdDate ? (
          <RelativeTime at={comment.createdDate} format="short" muted />
        ) : null}
      </Row>
      <Markdown content={comment.text} />
      {depth === 0 ? (
        <Row justify="end">
          <Button
            size="xs"
            variant="ghost"
            onPress={() => {
              set(replyToAtom, { id: comment.id, author: comment.author.displayName })
              set(anchorPathAtom, '')
              set(anchorLineAtom, '')
            }}
          >
            Reply
          </Button>
        </Row>
      ) : null}
      {comment.replies.length > 0 ? (
        <Stack gap="xs">
          {comment.replies.map((reply) => (
            <CommentItem key={reply.id} comment={reply} depth={depth + 1} />
          ))}
        </Stack>
      ) : null}
    </Box>
  )
}

function PrInspectorView() {
  const selected = read(selectedPrKeyAtom)
  const detail = read(detailAtom)
  const loading = read(detailLoadingAtom)
  const busy = read(actionBusyAtom)
  const tab = read(detailTabAtom)
  const confirmMerge = read(confirmMergeAtom)
  const mergeStrategy = read(mergeStrategyAtom)
  const mergeMessage = read(mergeMessageAtom)
  const confirmDecline = read(confirmDeclineAtom)
  const editingPr = read(editingPrAtom)
  const editTitle = read(editTitleAtom)
  const editDesc = read(editDescAtom)
  const activeDiffFile = read(activeDiffFileAtom)
  const activeDiffContent = read(activeDiffContentAtom)
  const diffLoading = read(diffLoadingAtom)
  const replyTo = read(replyToAtom)
  const anchorPath = read(anchorPathAtom)
  const anchorLine = read(anchorLineAtom)
  const commentDraft = read(commentDraftAtom)

  if (!selected) return null

  return (
    <Stack gap="sm">
      <Row justify="between" align="center" gap="xs">
        <Row gap="xs" align="center">
          <Button size="xs" variant="ghost" onPress={closePrDetail}>
            Back
          </Button>
          <Badge tone="neutral">#{selected.prId}</Badge>
          {detail ? <Badge tone={prStateTone(detail.pr.state)}>{detail.pr.state}</Badge> : null}
        </Row>
        <Row gap="xs">
          {detail?.pr.open ? (
            <IconButton
              icon="bell"
              label={detail.watching ? 'Stop watching pull request' : 'Watch pull request'}
              tooltip={detail.watching ? 'Watching PR (click to stop)' : 'Watch PR for notifications'}
              size="xs"
              variant={detail.watching ? 'solid' : 'ghost'}
              tone={detail.watching ? 'accent' : 'neutral'}
              disabled={busy}
              onPress={toggleWatchPr}
            />
          ) : null}
          <IconButton
            icon="refresh"
            label="Refresh pull request"
            size="xs"
            variant="ghost"
            disabled={loading}
            onPress={() => loadPrDetail(selected.projectKey, selected.repoSlug, selected.prId)}
          />
          {detail?.pr.url ? (
            <IconButton
              icon="open-external"
              label="Open in Bitbucket"
              size="xs"
              variant="ghost"
              onPress={() => openUrl(detail.pr.url)}
            />
          ) : null}
        </Row>
      </Row>

      {loading && !detail ? (
        <Stack gap="sm">
          <Skeleton shape="text" lines={2} label="Loading pull request" />
          <Skeleton shape="block" label="Loading pull request details" />
        </Stack>
      ) : detail ? (
        <Stack gap="sm">
          <Stack gap="xs">
            <Heading level={2}>{detail.pr.title}</Heading>
            <Row gap="xs" align="center" wrap>
              <Text size="xs" muted>
                {detail.pr.projectKey}/{detail.pr.repoSlug}
              </Text>
              <Text size="xs" muted>
                ·
              </Text>
              <Code>
                {detail.pr.fromBranch} → {detail.pr.toBranch}
              </Code>
            </Row>
            <Row gap="xs" align="center" wrap>
              <Text size="xs" muted>
                By {detail.pr.author.displayName}
              </Text>
              {detail.pr.updatedDate ? (
                <Text size="xs" muted>
                  · Updated <RelativeTime at={detail.pr.updatedDate} format="short" muted />
                </Text>
              ) : null}
              <Badge tone={buildTone(detail.buildSummary)}>{buildLabel(detail.buildSummary)}</Badge>
              {detail.watching ? <Badge tone="accent">Watching</Badge> : null}
            </Row>

            {detail.linkedJiraIssues.length > 0 ? (
              <Row gap="xs" wrap align="center">
                {detail.linkedJiraIssues.map((issue) => (
                  <Button
                    key={issue.key}
                    size="xs"
                    variant="outline"
                    icon="link"
                    tooltip={`${issue.key}: ${issue.summary}`}
                    onPress={() => openUrl(issue.url)}
                  >
                    {issue.key} · {issue.status}
                  </Button>
                ))}
              </Row>
            ) : null}
          </Stack>

          <Box border radius="md" padding="sm" gap="xs" background="muted">
            <Text size="xs" weight="semibold">
              Worktree & Agent
            </Text>
            <Row gap="xs" wrap>
              <Button
                size="xs"
                variant="solid"
                tone="accent"
                icon="branch"
                disabled={busy || (!detail.existingWorkspaceId && !detail.matchingProjectId)}
                onPress={() => triggerWorktreeAction(detail.pr, 'open')}
              >
                {detail.existingWorkspaceId ? 'Open Worktree' : 'Create Worktree'}
              </Button>
              <Button
                size="xs"
                variant="outline"
                icon="bot"
                disabled={busy || (!detail.existingWorkspaceId && !detail.matchingProjectId)}
                onPress={() => triggerWorktreeAction(detail.pr, 'review')}
              >
                Review with Agent
              </Button>
              <Button
                size="xs"
                variant="outline"
                icon="wrench"
                disabled={busy || (!detail.existingWorkspaceId && !detail.matchingProjectId)}
                onPress={() => triggerWorktreeAction(detail.pr, 'fix')}
              >
                Fix CI / Feedback
              </Button>
            </Row>
            {!detail.existingWorkspaceId && !detail.matchingProjectId ? (
              <Text size="xs" muted>
                Add {detail.pr.projectKey}/{detail.pr.repoSlug} as a Git project in Orca to create
                worktrees or launch agents.
              </Text>
            ) : null}
          </Box>

          <Tabs
            label="Pull Request Sections"
            value={tab}
            onChange={(next) => set(detailTabAtom, next)}
          >
            <Tab value="overview" label="Overview">
              <Stack gap="sm">
                {detail.pr.open && detail.mergeStatus ? (
                  detail.mergeStatus.conflicted ? (
                    <Callout tone="danger" title="Merge conflicts">
                      Resolve conflicts before merging this pull request.
                    </Callout>
                  ) : detail.mergeStatus.canMerge ? (
                    <Callout tone="success" title="Ready to merge">
                      All merge checks passed.
                    </Callout>
                  ) : (
                    <Callout tone="warning" title="Merge blocked">
                      {detail.mergeStatus.vetoes.length > 0
                        ? detail.mergeStatus.vetoes.map((v) => v.summaryMessage).join(' · ')
                        : 'Bitbucket merge checks are not satisfied yet.'}
                    </Callout>
                  )
                ) : null}

                {detail.pr.open ? (
                  <Box border radius="md" padding="sm" gap="xs" background="card">
                    <Text size="xs" weight="semibold">
                      Review & Merge
                    </Text>
                    <Row gap="xs" wrap>
                      <Button
                        size="xs"
                        tone="success"
                        variant={detail.pr.myReviewStatus === 'APPROVED' ? 'solid' : 'outline'}
                        icon="check"
                        disabled={busy}
                        onPress={() => submitReview('APPROVED')}
                      >
                        Approve
                      </Button>
                      <Button
                        size="xs"
                        tone="warning"
                        variant={detail.pr.myReviewStatus === 'NEEDS_WORK' ? 'solid' : 'outline'}
                        icon="warning"
                        disabled={busy}
                        onPress={() => submitReview('NEEDS_WORK')}
                      >
                        Needs Work
                      </Button>
                      {detail.pr.myReviewStatus && detail.pr.myReviewStatus !== 'UNAPPROVED' ? (
                        <Button
                          size="xs"
                          variant="ghost"
                          disabled={busy}
                          onPress={() => submitReview('UNAPPROVED')}
                        >
                          Unapprove
                        </Button>
                      ) : null}
                    </Row>
                    <Separator />
                    {confirmMerge ? (
                      <Stack gap="xs">
                        <Text size="xs" weight="medium">
                          Merge into {detail.pr.toBranch}
                        </Text>
                        <Select
                          label="Merge strategy"
                          value={mergeStrategy}
                          options={MERGE_STRATEGY_OPTIONS}
                          onChange={(v) => set(mergeStrategyAtom, v as MergeStrategyId)}
                        />
                        <Input
                          label="Commit message (optional)"
                          value={mergeMessage}
                          placeholder="Leave empty for Bitbucket default"
                          onChange={(v) => set(mergeMessageAtom, v)}
                        />
                        <Row gap="xs">
                          <Button
                            size="xs"
                            variant="solid"
                            tone="success"
                            disabled={busy}
                            onPress={submitMerge}
                          >
                            Confirm Merge
                          </Button>
                          <Button
                            size="xs"
                            variant="ghost"
                            disabled={busy}
                            onPress={() => set(confirmMergeAtom, false)}
                          >
                            Cancel
                          </Button>
                        </Row>
                      </Stack>
                    ) : confirmDecline ? (
                      <Row gap="xs" align="center" wrap>
                        <Text size="xs" weight="medium">
                          Decline PR #{detail.pr.id}?
                        </Text>
                        <Button
                          size="xs"
                          variant="solid"
                          tone="danger"
                          disabled={busy}
                          onPress={submitDecline}
                        >
                          Confirm Decline
                        </Button>
                        <Button
                          size="xs"
                          variant="ghost"
                          disabled={busy}
                          onPress={() => set(confirmDeclineAtom, false)}
                        >
                          Cancel
                        </Button>
                      </Row>
                    ) : (
                      <Row justify="between" align="center" gap="xs" wrap>
                        <Button
                          size="xs"
                          variant="outline"
                          tone="accent"
                          disabled={
                            busy || (detail.mergeStatus !== null && !detail.mergeStatus.canMerge)
                          }
                          onPress={() => set(confirmMergeAtom, true)}
                        >
                          Merge Pull Request
                        </Button>
                        <Button
                          size="xs"
                          variant="ghost"
                          tone="danger"
                          disabled={busy}
                          onPress={() => set(confirmDeclineAtom, true)}
                        >
                          Decline PR
                        </Button>
                      </Row>
                    )}
                  </Box>
                ) : detail.pr.state === 'DECLINED' ? (
                  <Row justify="start">
                    <Button
                      size="xs"
                      variant="outline"
                      tone="accent"
                      disabled={busy}
                      onPress={submitReopen}
                    >
                      Reopen Pull Request
                    </Button>
                  </Row>
                ) : null}

                <Box border radius="md" padding="sm" gap="xs" background="card">
                  <Row justify="between" align="center">
                    <Text size="xs" weight="semibold">
                      Description
                    </Text>
                    {detail.pr.open && !editingPr ? (
                      <Button
                        size="xs"
                        variant="ghost"
                        icon="edit"
                        onPress={() => {
                          set(editTitleAtom, detail.pr.title)
                          set(editDescAtom, detail.pr.description)
                          set(editingPrAtom, true)
                        }}
                      >
                        Edit
                      </Button>
                    ) : null}
                  </Row>
                  {editingPr ? (
                    <Stack gap="xs">
                      <Input
                        label="PR Title"
                        value={editTitle}
                        onChange={(v) => set(editTitleAtom, v)}
                      />
                      <Textarea
                        label="PR Description"
                        rows={4}
                        value={editDesc}
                        onChange={(v) => set(editDescAtom, v)}
                      />
                      <Row gap="xs">
                        <Button
                          size="xs"
                          variant="solid"
                          tone="accent"
                          disabled={busy || !editTitle.trim()}
                          onPress={submitPrEdit}
                        >
                          Save Changes
                        </Button>
                        <Button
                          size="xs"
                          variant="ghost"
                          disabled={busy}
                          onPress={() => set(editingPrAtom, false)}
                        >
                          Cancel
                        </Button>
                      </Row>
                    </Stack>
                  ) : detail.pr.description ? (
                    <Markdown content={detail.pr.description} />
                  ) : (
                    <Text size="xs" muted>
                      No description provided.
                    </Text>
                  )}
                </Box>

                <Box border radius="md" padding="sm" gap="xs" background="card">
                  <Text size="xs" weight="semibold">
                    Reviewers ({detail.pr.reviewers.length})
                  </Text>
                  {detail.pr.reviewers.length === 0 ? (
                    <Text size="xs" muted>
                      No reviewers assigned.
                    </Text>
                  ) : (
                    <Stack gap="xs">
                      {detail.pr.reviewers.map((rev) => (
                        <Row key={rev.user.slug} justify="between" align="center">
                          <Text size="xs">{rev.user.displayName}</Text>
                          <Badge tone={reviewTone(rev.status)}>{reviewLabel(rev.status)}</Badge>
                        </Row>
                      ))}
                    </Stack>
                  )}
                </Box>
              </Stack>
            </Tab>

            <Tab value="checks" label={`Checks (${detail.builds.length})`}>
              {detail.builds.length === 0 ? (
                <EmptyState
                  title="No CI builds reported"
                  description="No build statuses were found for the latest commit on this pull request."
                  icon="activity"
                />
              ) : (
                <Stack gap="xs">
                  {detail.builds.map((build) => (
                    <Box
                      key={build.key || build.name}
                      border
                      radius="sm"
                      padding="sm"
                      gap="xs"
                      background="card"
                    >
                      <Row justify="between" align="center" gap="xs">
                        <Row gap="xs" align="center" wrap>
                          <Badge tone={singleBuildTone(build.state)}>{build.state}</Badge>
                          <Text size="xs" weight="semibold">
                            {build.name}
                          </Text>
                        </Row>
                        {build.url ? (
                          <IconButton
                            icon="open-external"
                            label={`Open build ${build.name}`}
                            size="xs"
                            variant="ghost"
                            onPress={() => openUrl(build.url)}
                          />
                        ) : null}
                      </Row>
                      {build.description ? (
                        <Text size="xs" muted>
                          {build.description}
                        </Text>
                      ) : null}
                      {build.dateAdded ? (
                        <RelativeTime at={build.dateAdded} format="short" muted />
                      ) : null}
                    </Box>
                  ))}
                </Stack>
              )}
            </Tab>

            <Tab value="comments" label={`Comments (${detail.comments.length})`}>
              <Stack gap="sm">
                <Box border radius="md" padding="sm" gap="xs" background="card">
                  {replyTo ? (
                    <Row justify="between" align="center">
                      <Text size="xs" muted>
                        Replying to {replyTo.author}
                      </Text>
                      <Button size="xs" variant="ghost" onPress={() => set(replyToAtom, null)}>
                        Cancel reply
                      </Button>
                    </Row>
                  ) : anchorPath ? (
                    <Stack gap="xs">
                      <Row justify="between" align="center">
                        <Row gap="xs" align="center">
                          <Text size="xs" muted>
                            Anchored to
                          </Text>
                          <Code>{anchorPath}</Code>
                        </Row>
                        <Button
                          size="xs"
                          variant="ghost"
                          onPress={() => {
                            set(anchorPathAtom, '')
                            set(anchorLineAtom, '')
                          }}
                        >
                          Clear file
                        </Button>
                      </Row>
                      <Input
                        label="Line number (optional)"
                        value={anchorLine}
                        placeholder="e.g. 42 (leave empty for file-level comment)"
                        onChange={(v) => set(anchorLineAtom, v)}
                      />
                    </Stack>
                  ) : null}
                  <Textarea
                    label="Comment"
                    labelHidden
                    rows={3}
                    value={commentDraft}
                    placeholder="Write a review comment (Ctrl+Enter to post)..."
                    disabled={busy}
                    onChange={(v) => set(commentDraftAtom, v)}
                    onSubmit={submitComment}
                  />
                  <Row justify="end">
                    <Button
                      size="xs"
                      variant="solid"
                      tone="accent"
                      disabled={busy || !commentDraft.trim()}
                      onPress={submitComment}
                    >
                      {replyTo ? 'Post Reply' : anchorPath ? 'Post File Comment' : 'Post Comment'}
                    </Button>
                  </Row>
                </Box>

                {detail.comments.length === 0 ? (
                  <EmptyState
                    title="No comments yet"
                    description="Start the review conversation above."
                    icon="file-text"
                  />
                ) : (
                  <Stack gap="xs">
                    {detail.comments.map((comment) => (
                      <CommentItem key={comment.id} comment={comment} />
                    ))}
                  </Stack>
                )}
              </Stack>
            </Tab>

            <Tab value="files" label={`Files (${detail.changes.length})`}>
              {detail.changes.length === 0 ? (
                <EmptyState
                  title="No changed files"
                  description="Bitbucket did not return any changed files for this PR."
                  icon="file"
                />
              ) : (
                <Stack gap="xs">
                  {detail.changes.map((file) => {
                    const isOpen = activeDiffFile === file.path
                    return (
                      <Box
                        key={`${file.type}:${file.path}`}
                        border
                        radius="sm"
                        padding="xs"
                        gap="xs"
                        background="card"
                      >
                        <Row justify="between" align="center" gap="xs" wrap>
                          <Row gap="xs" align="center" wrap>
                            <Badge tone={fileChangeTone(file.type)}>{file.type}</Badge>
                            <Code>{file.path}</Code>
                          </Row>
                          <Row gap="xs">
                            <Button
                              size="xs"
                              variant="ghost"
                              icon="code"
                              onPress={() => loadFileDiff(file.path)}
                            >
                              {isOpen ? 'Hide Diff' : 'Diff'}
                            </Button>
                            <Button
                              size="xs"
                              variant="ghost"
                              onPress={() => {
                                set(replyToAtom, null)
                                set(anchorPathAtom, file.path)
                                set(anchorLineAtom, '')
                                set(detailTabAtom, 'comments')
                              }}
                            >
                              Comment
                            </Button>
                          </Row>
                        </Row>
                        {isOpen ? (
                          diffLoading ? (
                            <Skeleton shape="block" label={`Loading diff for ${file.path}`} />
                          ) : activeDiffContent !== null ? (
                            <CodeView
                              code={activeDiffContent}
                              language="diff"
                              label={file.path}
                              lineNumbers
                              maxHeight="md"
                            />
                          ) : null
                        ) : null}
                      </Box>
                    )
                  })}
                </Stack>
              )}
            </Tab>
          </Tabs>
        </Stack>
      ) : null}
    </Stack>
  )
}

function ActiveWorkspaceCard() {
  const status = read(workspaceStatusAtom)
  const busy = read(actionBusyAtom)
  if (!status || !status.configured) return null

  return (
    <Box border radius="md" padding="sm" gap="xs" background="card">
      <Row justify="between" align="center" gap="xs">
        <Row gap="xs" align="center" wrap>
          <Text size="xs" weight="semibold">
            Current Worktree
          </Text>
          {status.repo ? (
            <Badge tone="neutral">
              {status.repo.projectKey}/{status.repo.repoSlug}
            </Badge>
          ) : null}
        </Row>
        {status.branch ? <Code>{status.branch}</Code> : null}
      </Row>

      {status.error ? (
        <Text size="xs" tone="danger">
          {status.error}
        </Text>
      ) : status.activePr ? (
        <Stack gap="xs">
          <Row justify="between" align="center" gap="xs">
            <Row gap="xs" align="center" wrap>
              <Badge tone="accent">#{status.activePr.id}</Badge>
              <Badge tone={buildTone(status.buildSummary)}>{buildLabel(status.buildSummary)}</Badge>
              {status.activePr.reviewers.some((r) => r.status === 'NEEDS_WORK') ? (
                <Badge tone="warning">Needs Work</Badge>
              ) : status.activePr.reviewers.filter((r) => r.status === 'APPROVED').length > 0 ? (
                <Badge tone="success">
                  {status.activePr.reviewers.filter((r) => r.status === 'APPROVED').length} Approved
                </Badge>
              ) : null}
            </Row>
            {status.activePr.url ? (
              <IconButton
                icon="open-external"
                label="Open active PR in Bitbucket"
                size="xs"
                variant="ghost"
                onPress={() => openUrl(status.activePr!.url)}
              />
            ) : null}
          </Row>
          <Text size="sm" weight="medium">
            {status.activePr.title}
          </Text>
          <Row gap="xs" wrap>
            <Button
              size="xs"
              variant="solid"
              tone="accent"
              onPress={() =>
                loadPrDetail(
                  status.activePr!.projectKey,
                  status.activePr!.repoSlug,
                  status.activePr!.id
                )
              }
            >
              Inspect PR
            </Button>
            <Button
              size="xs"
              variant="outline"
              icon="wrench"
              disabled={busy}
              onPress={() => triggerWorktreeAction(status.activePr!, 'fix')}
            >
              Fix CI / Feedback
            </Button>
          </Row>
        </Stack>
      ) : status.repo && status.branch ? (
        <Row justify="between" align="center" gap="xs" wrap>
          <Text size="xs" muted>
            No open PR for {status.branch}
          </Text>
          <Button size="xs" variant="outline" icon="add" onPress={openCreatePrForCurrentBranch}>
            Create PR
          </Button>
        </Row>
      ) : (
        <Text size="xs" muted>
          Focus a Bitbucket Git worktree or configure a default project/repo in Settings.
        </Text>
      )}
    </Box>
  )
}

function PullRequestsTab() {
  const cfg = read(configAtom)
  const scope = read(prScope)
  const state = read(prState)
  const query = read(searchQuery)
  const prs = read(prListAtom)
  const resolvedRepo = read(prListRepoAtom)
  const loading = read(prListLoadingAtom)
  const error = read(prListErrorAtom)
  const busy = read(actionBusyAtom)

  if (cfg && !cfg.configured) {
    return (
      <EmptyState
        title="Connect Self-Hosted Bitbucket"
        description="Add your Bitbucket Data Center / Server URL and an HTTP Access Token to browse PRs, review code, monitor CI checks, and launch worktrees."
        icon="plug"
      >
        <Button variant="solid" tone="accent" onPress={() => set(activeTab, 'settings')}>
          Open Settings
        </Button>
      </EmptyState>
    )
  }

  const normalizedQuery = query.trim().toLowerCase()
  const filteredPrs = normalizedQuery
    ? prs.filter(
        (pr) =>
          pr.title.toLowerCase().includes(normalizedQuery) ||
          pr.fromBranch.toLowerCase().includes(normalizedQuery) ||
          pr.author.displayName.toLowerCase().includes(normalizedQuery) ||
          `${pr.projectKey}/${pr.repoSlug}`.toLowerCase().includes(normalizedQuery) ||
          `#${pr.id}`.includes(normalizedQuery)
      )
    : prs

  return (
    <Stack gap="sm">
      <ActiveWorkspaceCard />

      <Row gap="xs">
        <Box grow>
          <Select
            label="Scope"
            labelHidden
            value={scope}
            options={SCOPE_OPTIONS}
            onChange={(value) => {
              set(prScope, value as PrListScope)
              void loadPullRequests()
            }}
          />
        </Box>
        <Box grow>
          <Select
            label="State"
            labelHidden
            value={state}
            options={STATE_OPTIONS}
            onChange={(value) => {
              set(prState, value as PullRequestState | 'ALL')
              void loadPullRequests()
            }}
          />
        </Box>
      </Row>

      <Input
        label="Filter pull requests"
        labelHidden
        type="search"
        value={query}
        placeholder="Filter by title, #id, author, or branch..."
        onChange={(v) => set(searchQuery, v)}
      />

      {error ? (
        <Callout tone="danger" title="Failed to load pull requests">
          {error}
        </Callout>
      ) : null}

      {loading && prs.length === 0 ? (
        <Stack gap="xs">
          <Skeleton shape="block" label="Loading pull requests" />
          <Skeleton shape="block" label="Loading pull requests" />
        </Stack>
      ) : scope === 'repo' && !resolvedRepo ? (
        <EmptyState
          title="No Bitbucket repository detected"
          description="Open a worktree cloned from your Bitbucket server, switch Scope to Reviewing or All Dashboard, or set a default project/repo in Settings."
          icon="branch"
        >
          <Button
            size="xs"
            variant="outline"
            onPress={() => {
              set(prScope, 'reviewing')
              void loadPullRequests()
            }}
          >
            Show PRs to Review
          </Button>
        </EmptyState>
      ) : filteredPrs.length === 0 ? (
        <EmptyState
          title="No pull requests found"
          description={
            normalizedQuery
              ? 'No pull requests match your filter.'
              : 'No pull requests match the selected scope and state.'
          }
          icon="branch"
        />
      ) : (
        <Stack gap="xs">
          {filteredPrs.map((pr) => {
            const approvedCount = pr.reviewers.filter((r) => r.status === 'APPROVED').length
            const needsWork = pr.reviewers.some((r) => r.status === 'NEEDS_WORK')
            return (
              <Box
                key={`${pr.projectKey}/${pr.repoSlug}#${pr.id}`}
                border
                radius="md"
                padding="sm"
                gap="xs"
                background="card"
              >
                <Row justify="between" align="center" gap="xs">
                  <Row gap="xs" align="center" wrap>
                    <Badge tone={prStateTone(pr.state)}>#{pr.id}</Badge>
                    <Text size="xs" muted>
                      {pr.projectKey}/{pr.repoSlug}
                    </Text>
                    {pr.buildSummary && pr.buildSummary.total > 0 ? (
                      <Badge tone={buildTone(pr.buildSummary)}>
                        {buildLabel(pr.buildSummary)}
                      </Badge>
                    ) : null}
                    {needsWork ? (
                      <Badge tone="warning">Needs Work</Badge>
                    ) : approvedCount > 0 ? (
                      <Badge tone="success">{approvedCount} Approved</Badge>
                    ) : null}
                  </Row>
                  {pr.updatedDate ? (
                    <RelativeTime at={pr.updatedDate} format="short" muted />
                  ) : null}
                </Row>

                <Text size="sm" weight="semibold">
                  {pr.title}
                </Text>

                <Text size="xs" muted>
                  {pr.author.displayName} · {pr.fromBranch} → {pr.toBranch}
                  {pr.commentCount > 0 ? ` · ${pr.commentCount} comments` : ''}
                </Text>

                <Row justify="between" align="center" gap="xs">
                  <Row gap="xs">
                    <Button
                      size="xs"
                      variant="outline"
                      onPress={() => loadPrDetail(pr.projectKey, pr.repoSlug, pr.id)}
                    >
                      Inspect
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      icon="branch"
                      disabled={busy}
                      onPress={() => triggerWorktreeAction(pr, 'open')}
                    >
                      Worktree
                    </Button>
                  </Row>
                  {pr.url ? (
                    <IconButton
                      icon="open-external"
                      label={`Open PR #${pr.id} in Bitbucket`}
                      size="xs"
                      variant="ghost"
                      onPress={() => openUrl(pr.url)}
                    />
                  ) : null}
                </Row>
              </Box>
            )
          })}
        </Stack>
      )}
    </Stack>
  )
}

function CreatePrTab() {
  const cfg = read(configAtom)
  const projectKey = read(createProjectAtom)
  const repoSlug = read(createRepoAtom)
  const fromBranch = read(createFromBranchAtom)
  const toBranch = read(createToBranchAtom)
  const title = read(createTitleAtom)
  const description = read(createDescAtom)
  const reviewers = read(createReviewersAtom)
  const branches = read(createBranchesAtom)
  const branchesLoading = read(createBranchesLoadingAtom)
  const busy = read(createBusyAtom)

  if (cfg && !cfg.configured) {
    return (
      <EmptyState
        title="Configure Bitbucket first"
        description="Save your Bitbucket Server URL and HTTP Access Token in Settings before creating pull requests."
        icon="settings"
      >
        <Button variant="solid" tone="accent" onPress={() => set(activeTab, 'settings')}>
          Open Settings
        </Button>
      </EmptyState>
    )
  }

  const branchOptions = branches.map((b) => ({
    value: b.displayId,
    label: b.isDefault ? `${b.displayId} (default)` : b.displayId
  }))

  return (
    <Stack gap="sm">
      <Row gap="xs">
        <Box grow>
          <Field label="Project Key" required>
            <Input
              label="Project Key"
              labelHidden
              value={projectKey}
              placeholder="PROJ"
              onChange={(v) => set(createProjectAtom, v)}
            />
          </Field>
        </Box>
        <Box grow>
          <Field label="Repository Slug" required>
            <Input
              label="Repository Slug"
              labelHidden
              value={repoSlug}
              placeholder="my-service"
              onChange={(v) => set(createRepoAtom, v)}
            />
          </Field>
        </Box>
      </Row>

      <Row justify="between" align="center">
        <Text size="xs" muted>
          Fetch remote branches for target selection
        </Text>
        <Button
          size="xs"
          variant="ghost"
          icon="refresh"
          disabled={branchesLoading || !projectKey.trim() || !repoSlug.trim()}
          onPress={loadBranchesForCreate}
        >
          Load Branches
        </Button>
      </Row>

      <Field label="Source Branch" required>
        <Input
          label="Source Branch"
          labelHidden
          value={fromBranch}
          placeholder="feature/my-change"
          onChange={(v) => set(createFromBranchAtom, v)}
        />
      </Field>

      <Field label="Target Branch" required>
        {branchOptions.length > 0 ? (
          <Select
            label="Target Branch"
            labelHidden
            value={toBranch}
            placeholder="Select target branch"
            options={branchOptions}
            onChange={(v) => set(createToBranchAtom, v)}
          />
        ) : (
          <Input
            label="Target Branch"
            labelHidden
            value={toBranch}
            placeholder="main"
            onChange={(v) => set(createToBranchAtom, v)}
          />
        )}
      </Field>

      <Field label="Title" required>
        <Input
          label="Title"
          labelHidden
          value={title}
          placeholder="Add Bitbucket connector"
          onChange={(v) => set(createTitleAtom, v)}
        />
      </Field>

      <Field label="Description">
        <Textarea
          label="Description"
          labelHidden
          rows={4}
          value={description}
          placeholder="Summary of changes and testing notes..."
          onChange={(v) => set(createDescAtom, v)}
        />
      </Field>

      <Field
        label="Reviewers"
        description="Optional comma-separated Bitbucket usernames (e.g. alice, bob)."
      >
        <Input
          label="Reviewers"
          labelHidden
          value={reviewers}
          placeholder="alice, bob"
          onChange={(v) => set(createReviewersAtom, v)}
        />
      </Field>

      <Button variant="solid" tone="accent" icon="add" disabled={busy} onPress={submitCreatePr}>
        Create Pull Request
      </Button>
    </Stack>
  )
}

function SettingsTab() {
  const cfg = read(configAtom)
  const baseUrl = read(formBaseUrlAtom)
  const token = read(formTokenAtom)
  const defaultProject = read(formDefaultProjectAtom)
  const defaultRepo = read(formDefaultRepoAtom)
  const jiraBaseUrl = read(formJiraBaseUrlAtom)
  const jiraToken = read(formJiraTokenAtom)
  const jiraProject = read(formJiraProjectAtom)
  const specsProject = read(formSpecsProjectAtom)
  const specsRepo = read(formSpecsRepoAtom)
  const defaultAgent = read(formDefaultAgentAtom)
  const pollInterval = read(formPollIntervalAtom)
  const shareCreds = read(formShareCredsAtom)
  const busy = read(settingsBusyAtom)
  const info = read(connectionInfoAtom)
  const jiraInfo = read(jiraInfoAtom)

  return (
    <Stack gap="sm">
      <Heading level={3}>Bitbucket Data Center</Heading>

      <Field
        label="Bitbucket Server URL"
        description="Base URL of your self-hosted Bitbucket Data Center / Server (e.g. https://bitbucket.company.com)."
        required
      >
        <Input
          label="Bitbucket Server URL"
          labelHidden
          value={baseUrl}
          placeholder="https://bitbucket.company.com"
          onChange={(v) => set(formBaseUrlAtom, v)}
        />
      </Field>

      <Field
        label="HTTP Access Token"
        description="Stored encrypted in your OS keyring. Create one in Bitbucket under Manage Account → HTTP access tokens."
        required={!cfg?.hasToken}
      >
        <Stack gap="xs">
          <Input
            label="HTTP Access Token"
            labelHidden
            type="password"
            value={token}
            placeholder={
              cfg?.hasToken
                ? 'Token saved (enter a new token to replace)'
                : 'Paste Bitbucket HTTP Access Token'
            }
            onChange={(v) => set(formTokenAtom, v)}
          />
          {cfg?.hasToken ? (
            <Row justify="between" align="center">
              <Badge tone="success">Token saved</Badge>
              <Button size="xs" variant="ghost" tone="danger" disabled={busy} onPress={clearSavedToken}>
                Clear Token
              </Button>
            </Row>
          ) : null}
        </Stack>
      </Field>

      <Row gap="xs">
        <Box grow>
          <Field label="Default Project Key" description="Optional fallback">
            <Input
              label="Default Project Key"
              labelHidden
              value={defaultProject}
              placeholder="PROJ"
              onChange={(v) => set(formDefaultProjectAtom, v)}
            />
          </Field>
        </Box>
        <Box grow>
          <Field label="Default Repo Slug" description="Optional fallback">
            <Input
              label="Default Repo Slug"
              labelHidden
              value={defaultRepo}
              placeholder="my-repo"
              onChange={(v) => set(formDefaultRepoAtom, v)}
            />
          </Field>
        </Box>
      </Row>

      <Separator />
      <Heading level={3}>Jira Data Center & Specs Repo (Linked Issues & MCP)</Heading>

      <Field
        label="Jira Server URL"
        description="Optional self-hosted Jira Data Center URL for linked PR issue badges and the bitbucket-jira MCP server."
      >
        <Input
          label="Jira Server URL"
          labelHidden
          value={jiraBaseUrl}
          placeholder="https://jira.company.com"
          onChange={(v) => set(formJiraBaseUrlAtom, v)}
        />
      </Field>

      <Field
        label="Jira Personal Access Token"
        description="Stored encrypted in your OS keyring (Jira Profile → Personal Access Tokens)."
      >
        <Stack gap="xs">
          <Input
            label="Jira Personal Access Token"
            labelHidden
            type="password"
            value={jiraToken}
            placeholder={
              cfg?.hasJiraToken
                ? 'Jira token saved (enter a new token to replace)'
                : 'Paste Jira Personal Access Token'
            }
            onChange={(v) => set(formJiraTokenAtom, v)}
          />
          {cfg?.hasJiraToken ? (
            <Row justify="between" align="center">
              <Badge tone="success">Jira token saved</Badge>
              <Button
                size="xs"
                variant="ghost"
                tone="danger"
                disabled={busy}
                onPress={clearSavedJiraToken}
              >
                Clear Jira Token
              </Button>
            </Row>
          ) : null}
        </Stack>
      </Field>

      <Field label="Default Jira Project Key">
        <Input
          label="Default Jira Project Key"
          labelHidden
          value={jiraProject}
          placeholder="ENG"
          onChange={(v) => set(formJiraProjectAtom, v)}
        />
      </Field>

      <Row gap="xs">
        <Box grow>
          <Field label="Specs Repo Project" description="Dedicated specs repo">
            <Input
              label="Specs Repo Project"
              labelHidden
              value={specsProject}
              placeholder="ARCH"
              onChange={(v) => set(formSpecsProjectAtom, v)}
            />
          </Field>
        </Box>
        <Box grow>
          <Field label="Specs Repo Slug" description="Dedicated specs repo">
            <Input
              label="Specs Repo Slug"
              labelHidden
              value={specsRepo}
              placeholder="engineering-specs"
              onChange={(v) => set(formSpecsRepoAtom, v)}
            />
          </Field>
        </Box>
      </Row>

      <Separator />

      <Field
        label="Default Agent"
        description="Used when launching PR Review or Fix CI / Feedback workflows."
      >
        <Select
          label="Default Agent"
          labelHidden
          value={defaultAgent}
          options={AGENT_OPTIONS}
          onChange={(v) => set(formDefaultAgentAtom, v)}
        />
      </Field>

      <Field
        label="Status Poll Interval (seconds)"
        description="How often to refresh active PR & watched PR notifications (minimum 15s, or 0 to disable)."
      >
        <Input
          label="Status Poll Interval (seconds)"
          labelHidden
          value={pollInterval}
          placeholder="60"
          onChange={(v) => set(formPollIntervalAtom, v)}
        />
      </Field>

      <Switch
        label="Share Bitbucket & Jira credentials with Orca Agents & Bots (bitbucket-jira MCP)"
        checked={shareCreds}
        onChange={(checked) => set(formShareCredsAtom, checked)}
      />

      <Row gap="xs" wrap>
        <Button variant="solid" tone="accent" disabled={busy} onPress={() => saveSettings(true)}>
          Save & Test Connection
        </Button>
        <Button
          variant="outline"
          disabled={busy || !cfg?.configured}
          onPress={runConnectionTest}
        >
          Test Bitbucket
        </Button>
        <Button
          variant="outline"
          disabled={busy || !cfg?.jiraConfigured}
          onPress={runJiraTest}
        >
          Test Jira
        </Button>
      </Row>

      {info ? (
        <Callout tone="success" title={info.displayName}>
          Version {info.version}
          {info.currentUser
            ? ` · Signed in as ${info.currentUser.displayName} (@${info.currentUser.slug})`
            : ''}
        </Callout>
      ) : null}

      {jiraInfo ? (
        <Callout tone="success" title={jiraInfo.serverTitle}>
          Version {jiraInfo.version}
          {jiraInfo.currentUser ? ` · Signed in as ${jiraInfo.currentUser.displayName}` : ''}
        </Callout>
      ) : null}
    </Stack>
  )
}

// --- Root Panel ---

export default function Panel() {
  const tab = read(activeTab)
  const selectedPr = read(selectedPrKeyAtom)
  const banner = read(bannerAtom)
  const status = read(workspaceStatusAtom)

  return (
    <Stack gap="sm">
      <Row justify="between" align="center">
        <Row gap="xs" align="center">
          <Heading level={1}>Bitbucket</Heading>
          {status?.pendingReviewCount ? (
            <Badge tone="accent">{status.pendingReviewCount} to review</Badge>
          ) : null}
        </Row>
        <Row gap="xs">
          <IconButton
            icon="refresh"
            label="Refresh Bitbucket"
            size="xs"
            variant="ghost"
            onPress={refreshAll}
          />
          <IconButton
            icon="settings"
            label="Bitbucket Settings"
            size="xs"
            variant="ghost"
            onPress={() => {
              closePrDetail()
              set(activeTab, 'settings')
            }}
          />
        </Row>
      </Row>

      {banner ? (
        <Callout tone={banner.tone}>
          <Row justify="between" align="center" gap="xs">
            <Text size="xs">{banner.text}</Text>
            <IconButton
              icon="close"
              label="Dismiss message"
              size="xs"
              variant="ghost"
              onPress={() => set(bannerAtom, null)}
            />
          </Row>
        </Callout>
      ) : null}

      {selectedPr ? (
        <PrInspectorView />
      ) : (
        <Tabs
          label="Bitbucket Connector Views"
          value={tab}
          onChange={(next) => {
            set(activeTab, next)
            if (next === 'create') {
              void loadBranchesForCreate()
            }
          }}
        >
          <Tab value="prs" label="Pull Requests" icon="branch">
            <PullRequestsTab />
          </Tab>
          <Tab value="create" label="Create PR" icon="add">
            <CreatePrTab />
          </Tab>
          <Tab value="settings" label="Settings" icon="settings">
            <SettingsTab />
          </Tab>
        </Tabs>
      )}
    </Stack>
  )
}
