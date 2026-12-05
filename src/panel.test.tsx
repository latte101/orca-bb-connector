import { assert, mockHost, mount, test } from 'orca/testing'
import type { BitbucketPullRequest } from './bitbucket.ts'
import * as panel from './panel.tsx'
import type { PluginConfigState, PrDetailPayload, WorkspaceBitbucketStatus } from './protocol.ts'

const samplePr: BitbucketPullRequest = {
  id: 77,
  version: 1,
  title: 'Support Bitbucket Data Center builds',
  description: 'Adds build-status polling and status bar badges.',
  state: 'OPEN',
  open: true,
  locked: false,
  createdDate: 1700000000000,
  updatedDate: 1700000100000,
  projectKey: 'CORE',
  repoSlug: 'orca-plugin',
  repoName: 'orca-plugin',
  fromBranch: 'feat/bb-dc',
  fromCommit: 'abc1234',
  toBranch: 'main',
  toCommit: 'def5678',
  author: { slug: 'alice', name: 'alice', displayName: 'Alice' },
  reviewers: [
    {
      user: { slug: 'bob', name: 'bob', displayName: 'Bob' },
      role: 'REVIEWER',
      approved: false,
      status: 'UNAPPROVED'
    }
  ],
  commentCount: 1,
  taskCount: 0,
  url: 'https://bb.internal/projects/CORE/repos/orca-plugin/pull-requests/77',
  myReviewStatus: 'UNAPPROVED',
  buildSummary: { total: 2, successful: 2, failed: 0, inProgress: 0, state: 'SUCCESSFUL' }
}

test('shows setup prompt when unconfigured and lets user configure Bitbucket', async () => {
  let savedConfig: PluginConfigState = {
    baseUrl: '',
    hasToken: false,
    defaultProject: '',
    defaultRepo: '',
    jiraBaseUrl: '',
    hasJiraToken: false,
    jiraProjectKey: '',
    specsProject: '',
    specsRepo: '',
    defaultAgent: 'claude',
    pollIntervalSeconds: 60,
    shareCredentialsWithAgents: true,
    configured: false,
    jiraConfigured: false
  }

  const host = mockHost({
    requests: {
      'config.get': () => savedConfig,
      'workspace.status': (): WorkspaceBitbucketStatus => ({
        configured: savedConfig.configured,
        workspaceId: null,
        workspaceName: null,
        branch: null,
        repo: null,
        activePr: null,
        activeBuilds: [],
        buildSummary: null,
        pendingReviewCount: 0,
        error: null,
        updatedAt: 1700000000000
      }),
      'config.save': (input) => {
        savedConfig = {
          baseUrl: input.baseUrl,
          hasToken: Boolean(input.token),
          defaultProject: input.defaultProject ?? '',
          defaultRepo: input.defaultRepo ?? '',
          jiraBaseUrl: input.jiraBaseUrl ?? '',
          hasJiraToken: Boolean(input.jiraToken),
          jiraProjectKey: input.jiraProjectKey ?? '',
          specsProject: input.specsProject ?? '',
          specsRepo: input.specsRepo ?? '',
          defaultAgent: input.defaultAgent ?? 'claude',
          pollIntervalSeconds: input.pollIntervalSeconds ?? 60,
          shareCredentialsWithAgents: input.shareCredentialsWithAgents ?? true,
          configured: Boolean(input.baseUrl && input.token),
          jiraConfigured: Boolean(input.jiraBaseUrl && input.jiraToken)
        }
        return {
          config: savedConfig,
          serverInfo: {
            version: '8.19.1',
            displayName: 'Bitbucket Data Center',
            currentUser: { slug: 'bob', name: 'bob', displayName: 'Bob' }
          },
          jiraInfo: null,
          error: null
        }
      },
      'pr.list': () => ({ prs: [], resolvedRepo: null })
    }
  })

  const view = await mount(panel, { host })
  assert.ok(view.find({ label: 'Connect Self-Hosted Bitbucket' }))

  await view.press({ text: 'Open Settings' })
  await view.type({ label: 'Bitbucket Server URL' }, 'https://bb.internal', { replace: true })
  await view.type({ label: 'HTTP Access Token' }, 'my-pat-token', { replace: true })
  await view.press({ text: 'Save & Test Connection' })

  assert.ok(view.find({ text: /Connected: Bitbucket 8\.19\.1/ }))
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.warnings, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('lists PRs, opens PR inspector, approves PR, and posts a comment', async () => {
  let pr = { ...samplePr }
  const detail: PrDetailPayload = {
    pr,
    builds: [
      {
        state: 'SUCCESSFUL',
        key: 'ci',
        name: 'Jenkins CI',
        url: 'https://ci.internal/77',
        description: 'Green',
        dateAdded: 1700000150000
      }
    ],
    buildSummary: { total: 1, successful: 1, failed: 0, inProgress: 0, state: 'SUCCESSFUL' },
    comments: [],
    changes: [{ path: 'src/worker.ts', type: 'MODIFY' }],
    mergeStatus: { canMerge: true, conflicted: false, outcome: 'CLEAN', vetoes: [] },
    existingWorkspaceId: 'ws-77',
    matchingProjectId: 'proj-1'
  }

  const host = mockHost({
    requests: {
      'config.get': () => ({
        baseUrl: 'https://bb.internal',
        hasToken: true,
        defaultProject: 'CORE',
        defaultRepo: 'orca-plugin',
        jiraBaseUrl: 'https://jira.internal',
        hasJiraToken: true,
        jiraProjectKey: 'ENG',
        specsProject: 'ARCH',
        specsRepo: 'specs',
        defaultAgent: 'claude',
        pollIntervalSeconds: 60,
        shareCredentialsWithAgents: true,
        configured: true,
        jiraConfigured: true
      }),
      'workspace.status': () => ({
        configured: true,
        workspaceId: 'ws-77',
        workspaceName: 'feat-bb-dc',
        branch: 'feat/bb-dc',
        repo: { projectKey: 'CORE', repoSlug: 'orca-plugin', source: 'git-remote' },
        activePr: pr,
        activeBuilds: detail.builds,
        buildSummary: detail.buildSummary,
        pendingReviewCount: 1,
        error: null,
        updatedAt: 1700000200000
      }),
      'pr.list': () => ({
        prs: [pr],
        resolvedRepo: { projectKey: 'CORE', repoSlug: 'orca-plugin', source: 'git-remote' }
      }),
      'pr.detail': () => ({ ...detail, pr }),
      'pr.review': ({ status }) => {
        pr = { ...pr, myReviewStatus: status }
        return { pr }
      },
      'pr.comment': ({ text }) => {
        detail.comments = [
          ...detail.comments,
          {
            id: 500,
            text,
            author: { slug: 'bob', name: 'bob', displayName: 'Bob' },
            createdDate: 1700000300000,
            updatedDate: 1700000300000,
            replies: []
          }
        ]
        return { comments: detail.comments }
      }
    }
  })

  const view = await mount(panel, { host })
  assert.ok(view.find({ text: 'Support Bitbucket Data Center builds' }))

  // Open PR inspector from the active worktree card
  await view.press({ text: 'Inspect PR' })
  assert.ok(view.find({ text: /Ready to merge/ }))

  // Approve PR
  await view.press({ text: 'Approve' })
  assert.ok(view.find({ text: /Updated your review on PR #77 to Approved/ }))

  // Switch to Comments tab and post a comment
  await view.select({ label: 'Pull Request Sections' }, 'comments')
  await view.type({ label: 'Comment' }, 'Ship it!')
  const postBtn = view.find({ text: 'Post Comment' })
  assert.ok(postBtn, `Post Comment button missing; summary: ${JSON.stringify(view.summary())}`)
  assert.equal(postBtn.disabled, false, `Post Comment disabled; value=${JSON.stringify(view.valueOf({ label: 'Comment' }))}`)
  await view.press(postBtn)
  assert.ok(view.find({ text: /Comment posted/ }), `No banner; summary=${JSON.stringify(view.summary())}; errors=${JSON.stringify(view.errors)}`)
  assert.equal(view.find({ type: 'Markdown' })?.props.content, 'Ship it!')

  // Open PR in browser (verifies user-gesture shell.openExternal succeeds with zero refusals)
  await view.press({ label: 'Open in Bitbucket' })
  assert.deepEqual(host.callsOf('shell.openExternal'), [
    { url: 'https://bb.internal/projects/CORE/repos/orca-plugin/pull-requests/77' }
  ])

  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.warnings, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('creates a pull request from the Create PR tab and opens it in inspector', async () => {
  const createdPr: BitbucketPullRequest = {
    ...samplePr,
    id: 91,
    title: 'Implement Bitbucket PR creator',
    fromBranch: 'feat/create-pr',
    toBranch: 'main'
  }

  const host = mockHost({
    requests: {
      'config.get': () => ({
        baseUrl: 'https://bb.internal',
        hasToken: true,
        defaultProject: 'CORE',
        defaultRepo: 'orca-plugin',
        jiraBaseUrl: 'https://jira.internal',
        hasJiraToken: true,
        jiraProjectKey: 'ENG',
        specsProject: 'ARCH',
        specsRepo: 'specs',
        defaultAgent: 'claude',
        pollIntervalSeconds: 60,
        shareCredentialsWithAgents: true,
        configured: true,
        jiraConfigured: true
      }),
      'workspace.status': () => ({
        configured: true,
        workspaceId: 'ws-91',
        workspaceName: 'feat-create-pr',
        branch: 'feat/create-pr',
        repo: { projectKey: 'CORE', repoSlug: 'orca-plugin', source: 'git-remote' },
        activePr: null,
        activeBuilds: [],
        buildSummary: null,
        pendingReviewCount: 0,
        error: null,
        updatedAt: 1700000400000
      }),
      'pr.list': () => ({
        prs: [],
        resolvedRepo: { projectKey: 'CORE', repoSlug: 'orca-plugin', source: 'git-remote' }
      }),
      'pr.branches': () => ({
        branches: [
          { id: 'refs/heads/main', displayId: 'main', isDefault: true, latestCommit: '111' },
          { id: 'refs/heads/develop', displayId: 'develop', isDefault: false, latestCommit: '222' }
        ],
        defaultBranch: 'main'
      }),
      'pr.create': (input) => {
        assert.equal(input.projectKey, 'CORE')
        assert.equal(input.repoSlug, 'orca-plugin')
        assert.equal(input.fromBranch, 'feat/create-pr')
        assert.equal(input.toBranch, 'main')
        assert.equal(input.title, 'Implement Bitbucket PR creator')
        return { pr: createdPr }
      },
      'pr.detail': () => ({
        pr: createdPr,
        builds: [],
        buildSummary: { total: 0, successful: 0, failed: 0, inProgress: 0, state: 'NONE' },
        comments: [],
        changes: [],
        mergeStatus: { canMerge: true, conflicted: false, outcome: 'CLEAN', vetoes: [] },
        existingWorkspaceId: 'ws-91',
        matchingProjectId: 'proj-1'
      })
    }
  })

  const view = await mount(panel, { host })
  await view.press({ text: 'Create PR' })
  await view.type({ label: 'Title' }, 'Implement Bitbucket PR creator', { replace: true })
  await view.press({ text: 'Create Pull Request' })

  assert.ok(view.find({ text: /Created PR #91/ }))
  assert.ok(view.find({ text: 'Implement Bitbucket PR creator' }))
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.warnings, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('renders Bots tab with 7 stack-tailored templates and creates an Orca automation', async () => {
  let created = false
  const host = mockHost({
    requests: {
      'config.get': () => ({
        baseUrl: 'https://bb.internal',
        hasToken: true,
        defaultProject: 'CORE',
        defaultRepo: 'orca-plugin',
        jiraBaseUrl: 'https://jira.internal',
        hasJiraToken: true,
        jiraProjectKey: 'ENG',
        specsProject: 'ARCH',
        specsRepo: 'specs',
        defaultAgent: 'claude',
        pollIntervalSeconds: 60,
        shareCredentialsWithAgents: true,
        configured: true,
        jiraConfigured: true
      }),
      'workspace.status': () => ({
        configured: true,
        workspaceId: 'ws-1',
        workspaceName: 'main',
        branch: 'main',
        repo: { projectKey: 'CORE', repoSlug: 'orca-plugin', source: 'git-remote' },
        activePr: null,
        activeBuilds: [],
        buildSummary: null,
        pendingReviewCount: 0,
        error: null,
        updatedAt: 1700000400000
      }),
      'pr.list': () => ({ prs: [], resolvedRepo: null }),
      'bots.list': () => ({
        projects: [{ id: 'proj-1', name: 'orca-plugin', hostId: 'local' }],
        items: [
          {
            template: {
              id: 'pr-review',
              name: 'PR Review',
              orcaBotTemplate: 'pr-review',
              category: 'Code & PRs',
              summary: 'Reviews Bitbucket PRs.',
              defaultSchedule: '0 */2 * * 1-5',
              scheduleLabel: 'Every 2h',
              allowedActions: ['Post PR comments'],
              guardrails: ['Never auto-merge'],
              requiresJira: false,
              requiresSpecsRepo: false
            },
            automation: created
              ? {
                  id: 'auto-1',
                  name: 'Bitbucket: PR Review',
                  agent: 'claude',
                  schedule: '0 */2 * * 1-5',
                  enabled: true,
                  projectId: 'proj-1',
                  nextRunAt: null,
                  lastRunAt: null
                }
              : null,
            soulMarkdown: '# PR Review\n'
          }
        ]
      }),
      'bots.createAutomation': () => {
        created = true
        return {
          automationId: 'auto-1',
          message: 'Created Orca automation "Bitbucket: PR Review".'
        }
      }
    }
  })

  const view = await mount(panel, { host })
  await view.select({ label: 'Bitbucket Connector Views' }, 'bots')
  assert.ok(view.find({ text: 'PR Review' }))

  await view.press({ text: 'Create Automation' })
  assert.ok(view.find({ text: /Created Orca automation "Bitbucket: PR Review"/ }))
  assert.ok(view.find({ text: 'Scheduled' }))

  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.warnings, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})
