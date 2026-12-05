import type {
  BitbucketBranch,
  BitbucketBuild,
  BitbucketChangedFile,
  BitbucketComment,
  BitbucketMergeStatus,
  BitbucketPullRequest,
  BitbucketServerInfo,
  BuildSummary,
  MergeStrategyId,
  PullRequestState,
  ReviewStatus
} from './bitbucket.ts'
import type { JiraIssueSummary, JiraServerInfo } from './jira.ts'

export type PluginConfigState = {
  baseUrl: string
  hasToken: boolean
  defaultProject: string
  defaultRepo: string
  jiraBaseUrl: string
  hasJiraToken: boolean
  jiraProjectKey: string
  specsProject: string
  specsRepo: string
  defaultAgent: string
  pollIntervalSeconds: number
  shareCredentialsWithAgents: boolean
  configured: boolean
  jiraConfigured: boolean
}

export type RepoCoords = {
  projectKey: string
  repoSlug: string
  source: 'git-remote' | 'default-setting'
}

export type WorkspaceBitbucketStatus = {
  configured: boolean
  workspaceId: string | null
  workspaceName: string | null
  branch: string | null
  repo: RepoCoords | null
  activePr: BitbucketPullRequest | null
  activeBuilds: BitbucketBuild[]
  buildSummary: BuildSummary | null
  pendingReviewCount: number
  error: string | null
  updatedAt: number
}

export type PrListScope = 'repo' | 'reviewing' | 'authored' | 'dashboard'

export type PrDetailPayload = {
  pr: BitbucketPullRequest
  builds: BitbucketBuild[]
  buildSummary: BuildSummary
  comments: BitbucketComment[]
  changes: BitbucketChangedFile[]
  mergeStatus: BitbucketMergeStatus | null
  linkedJiraIssues: JiraIssueSummary[]
  watching: boolean
  existingWorkspaceId: string | null
  matchingProjectId: string | null
}

export type PrWorktreeMode = 'open' | 'review' | 'fix'

declare module 'orca' {
  interface PluginRequests {
    'config.get': {
      output: PluginConfigState
    }
    'config.save': {
      input: {
        baseUrl: string
        token?: string
        clearToken?: boolean
        defaultProject?: string
        defaultRepo?: string
        jiraBaseUrl?: string
        jiraToken?: string
        clearJiraToken?: boolean
        jiraProjectKey?: string
        specsProject?: string
        specsRepo?: string
        defaultAgent?: string
        pollIntervalSeconds?: number
        shareCredentialsWithAgents?: boolean
        testConnection?: boolean
      }
      output: {
        config: PluginConfigState
        serverInfo: BitbucketServerInfo | null
        jiraInfo: JiraServerInfo | null
        error: string | null
      }
    }
    'config.test': {
      output: {
        ok: boolean
        serverInfo: BitbucketServerInfo | null
        error: string | null
      }
    }
    'jira.test': {
      output: {
        ok: boolean
        jiraInfo: JiraServerInfo | null
        error: string | null
      }
    }
    'workspace.status': {
      input: { refresh?: boolean } | undefined
      output: WorkspaceBitbucketStatus
    }
    'pr.list': {
      input: {
        scope: PrListScope
        state: PullRequestState | 'ALL'
        projectKey?: string
        repoSlug?: string
      }
      output: {
        prs: BitbucketPullRequest[]
        resolvedRepo: RepoCoords | null
      }
    }
    'pr.detail': {
      input: {
        projectKey: string
        repoSlug: string
        prId: number
      }
      output: PrDetailPayload
    }
    'pr.diff': {
      input: {
        projectKey: string
        repoSlug: string
        prId: number
        filePath: string
      }
      output: {
        diff: string
      }
    }
    'pr.review': {
      input: {
        projectKey: string
        repoSlug: string
        prId: number
        status: ReviewStatus
      }
      output: {
        pr: BitbucketPullRequest
      }
    }
    'pr.comment': {
      input: {
        projectKey: string
        repoSlug: string
        prId: number
        text: string
        parentId?: number
        path?: string
        line?: number
        lineType?: 'ADDED' | 'REMOVED' | 'CONTEXT'
      }
      output: {
        comments: BitbucketComment[]
      }
    }
    'pr.update': {
      input: {
        projectKey: string
        repoSlug: string
        prId: number
        version: number
        title: string
        description: string
      }
      output: {
        pr: BitbucketPullRequest
      }
    }
    'pr.decline': {
      input: {
        projectKey: string
        repoSlug: string
        prId: number
        version: number
      }
      output: {
        pr: BitbucketPullRequest
      }
    }
    'pr.reopen': {
      input: {
        projectKey: string
        repoSlug: string
        prId: number
        version: number
      }
      output: {
        pr: BitbucketPullRequest
      }
    }
    'pr.merge': {
      input: {
        projectKey: string
        repoSlug: string
        prId: number
        version: number
        strategyId?: MergeStrategyId
        message?: string
      }
      output: {
        pr: BitbucketPullRequest
      }
    }
    'pr.watch': {
      input: {
        projectKey: string
        repoSlug: string
        prId: number
        watching: boolean
      }
      output: {
        watching: boolean
      }
    }
    'pr.branches': {
      input: {
        projectKey: string
        repoSlug: string
      }
      output: {
        branches: BitbucketBranch[]
        defaultBranch: string | null
      }
    }
    'pr.create': {
      input: {
        projectKey: string
        repoSlug: string
        title: string
        description: string
        fromBranch: string
        toBranch: string
        reviewers?: string[]
      }
      output: {
        pr: BitbucketPullRequest
      }
    }
    'pr.openWorktree': {
      input: {
        projectKey: string
        repoSlug: string
        prId: number
        mode: PrWorktreeMode
      }
      output: {
        workspaceId: string
        terminalId: string | null
        created: boolean
        message: string
      }
    }
  }

  interface PluginPanelEvents {
    'status.updated': WorkspaceBitbucketStatus
  }
}
