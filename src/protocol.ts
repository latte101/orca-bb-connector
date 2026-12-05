import type {
  BitbucketBranch,
  BitbucketBuild,
  BitbucketChangedFile,
  BitbucketComment,
  BitbucketMergeStatus,
  BitbucketPullRequest,
  BitbucketServerInfo,
  BuildSummary,
  PullRequestState,
  ReviewStatus
} from './bitbucket.ts'
import type { BotTemplateDefinition, BotTemplateId } from './bots.ts'
import type { JiraServerInfo } from './jira.ts'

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
  existingWorkspaceId: string | null
  matchingProjectId: string | null
}

export type PrWorktreeMode = 'open' | 'review' | 'fix'

export type BotAutomationInfo = {
  id: string
  name: string
  agent: string
  schedule: string | null
  enabled: boolean
  projectId: string | null
  nextRunAt: number | null
  lastRunAt: number | null
}

export type BotCatalogItem = {
  template: BotTemplateDefinition
  automation: BotAutomationInfo | null
  soulMarkdown: string
}

export type OrcaProjectChoice = {
  id: string
  name: string
  hostId: string | null
}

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
      }
      output: {
        comments: BitbucketComment[]
      }
    }
    'pr.merge': {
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
    'bots.list': {
      output: {
        items: BotCatalogItem[]
        projects: OrcaProjectChoice[]
      }
    }
    'bots.createAutomation': {
      input: {
        templateId: BotTemplateId
        schedule?: string
        projectId?: string
        agent?: string
        enabled?: boolean
      }
      output: {
        automationId: string
        message: string
      }
    }
    'bots.toggleAutomation': {
      input: {
        automationId: string
        enabled: boolean
      }
      output: {
        updated: boolean
        message: string
      }
    }
    'bots.deleteAutomation': {
      input: {
        automationId: string
      }
      output: {
        deleted: boolean
        message: string
      }
    }
    'bots.runNow': {
      input: {
        templateId: BotTemplateId
      }
      output: {
        workspaceId: string
        terminalId: string
        message: string
      }
    }
  }

  interface PluginPanelEvents {
    'status.updated': WorkspaceBitbucketStatus
  }
}
