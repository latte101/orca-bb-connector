import { assert, mockHost, mountWorker, test } from 'orca/testing'
import type { FetchLike } from './bitbucket.ts'
import { createBitbucketWorker } from './worker.ts'

function jsonResponse(body: unknown, init?: { status?: number; headers?: Record<string, string> }) {
  return new Response(JSON.stringify(body), {
    status: init?.status ?? 200,
    headers: {
      'content-type': 'application/json',
      ...(init?.headers ?? {})
    }
  })
}

function makeSamplePr(overrides: Record<string, unknown> = {}) {
  return {
    id: 42,
    version: 2,
    title: 'Migrate auth to Bearer tokens',
    description: 'Uses HTTP Access Tokens for Bitbucket DC.',
    state: 'OPEN',
    open: true,
    createdDate: 1700000000000,
    updatedDate: 1700000500000,
    fromRef: {
      id: 'refs/heads/feat/pat-auth',
      displayId: 'feat/pat-auth',
      latestCommit: 'commit999',
      repository: { slug: 'platform-api', name: 'platform-api', project: { key: 'CORE' } }
    },
    toRef: {
      id: 'refs/heads/main',
      displayId: 'main',
      latestCommit: 'commit000',
      repository: { slug: 'platform-api', name: 'platform-api', project: { key: 'CORE' } }
    },
    author: { user: { slug: 'alice', name: 'alice', displayName: 'Alice' } },
    reviewers: [
      {
        user: { slug: 'dev', name: 'dev', displayName: 'Dev User' },
        role: 'REVIEWER',
        approved: false,
        status: 'UNAPPROVED'
      }
    ],
    properties: { commentCount: 1, openTaskCount: 0 },
    links: { self: [{ href: 'https://bb.local/projects/CORE/repos/platform-api/pull-requests/42' }] },
    ...overrides
  }
}

test('worker detects active worktree PR, updates status bar, handles reviews, and launches agent', async () => {
  let prState = makeSamplePr()
  const comments: unknown[] = [
    {
      action: 'COMMENTED',
      comment: {
        id: 101,
        text: 'Please add a test for 401 handling.',
        author: { slug: 'reviewer', name: 'reviewer', displayName: 'Reviewer' },
        createdDate: 1700000300000,
        comments: []
      }
    }
  ]

  const mockFetch: FetchLike = async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'

    if (url.includes('/rest/api/1.0/application-properties')) {
      return jsonResponse({ version: '8.19.0', displayName: 'Bitbucket' })
    }
    if (url.includes('/rest/api/1.0/dashboard/pull-requests')) {
      return jsonResponse({ values: [prState] }, { headers: { 'x-ausername': 'dev' } })
    }
    if (url.includes('/rest/api/1.0/users/dev')) {
      return jsonResponse({ slug: 'dev', name: 'dev', displayName: 'Dev User' })
    }
    if (url.includes('/pull-requests/42/participants/dev') && method === 'PUT') {
      const body = JSON.parse(String(init?.body)) as { status: string; approved: boolean }
      prState = makeSamplePr({
        reviewers: [
          {
            user: { slug: 'dev', name: 'dev', displayName: 'Dev User' },
            role: 'REVIEWER',
            approved: body.approved,
            status: body.status
          }
        ]
      })
      return jsonResponse(prState.reviewers[0])
    }
    if (url.includes('/pull-requests/42/comments') && method === 'POST') {
      const body = JSON.parse(String(init?.body)) as { text: string }
      const newComment = {
        id: 102,
        text: body.text,
        author: { slug: 'dev', name: 'dev', displayName: 'Dev User' },
        createdDate: 1700000600000,
        comments: []
      }
      comments.push({ action: 'COMMENTED', comment: newComment })
      return jsonResponse(newComment)
    }
    if (url.includes('/pull-requests/42/activities')) {
      return jsonResponse({ values: comments })
    }
    if (url.includes('/pull-requests/42/changes')) {
      return jsonResponse({
        values: [{ type: 'MODIFY', path: { toString: 'src/auth.ts' } }]
      })
    }
    if (url.includes('/pull-requests/42/merge') && method === 'GET') {
      return jsonResponse({ canMerge: true, conflicted: false, outcome: 'CLEAN', vetoes: [] })
    }
    if (url.includes('/pull-requests/42/merge') && method === 'POST') {
      prState = makeSamplePr({ state: 'MERGED', open: false })
      return jsonResponse(prState)
    }
    if (url.includes('/pull-requests/42')) {
      return jsonResponse(prState)
    }
    if (url.includes('/pull-requests')) {
      return jsonResponse({ values: [prState] })
    }
    if (url.includes('/commits/commit999/builds')) {
      return jsonResponse({
        values: [
          {
            state: 'FAILED',
            key: 'ci-build',
            name: 'CI Pipeline',
            url: 'https://ci.local/42',
            description: '2 unit tests failed',
            dateAdded: 1700000400000
          }
        ]
      })
    }
    return jsonResponse({}, { status: 404 })
  }

  const host = mockHost({
    settings: {
      baseUrl: 'https://bb.local',
      defaultProject: '',
      defaultRepo: '',
      defaultAgent: 'claude',
      pollIntervalSeconds: 0
    },
    secrets: {
      'bitbucket.httpAccessToken': 'pat-xyz'
    },
    results: {
      'workspace.readContext': {
        workspaceId: 'ws-1',
        branch: 'feat/pat-auth',
        displayName: 'feat-pat-auth',
        terminals: []
      },
      'workspace.list': {
        workspaces: [
          {
            id: 'ws-1',
            kind: 'worktree',
            name: 'feat-pat-auth',
            project: 'platform-api',
            projectId: 'proj-1',
            path: '/repos/platform-api/wt-1',
            branch: 'feat/pat-auth',
            hostId: 'local'
          }
        ],
        truncated: false
      },
      'project.list': {
        projects: [
          {
            id: 'proj-1',
            name: 'platform-api',
            kind: 'git',
            hostId: 'local',
            path: '/repos/platform-api'
          }
        ],
        truncated: false
      },
      'workspace.open': { opened: true },
      'agent.launch': { terminalId: 'term-99' },
      'statusBar.update': { ok: true }
    }
  })

  const worker = await mountWorker(
    {
      default: createBitbucketWorker({
        fetchImpl: mockFetch,
        detectGitRemoteImpl: async () => 'https://bb.local/scm/CORE/platform-api.git',
        enablePolling: false,
        now: () => 1700001000000
      })
    },
    { host }
  )

  const status = await worker.request('workspace.status', { refresh: true })
  assert.equal(status.configured, true)
  assert.equal(status.repo?.projectKey, 'CORE')
  assert.equal(status.repo?.repoSlug, 'platform-api')
  assert.equal(status.activePr?.id, 42)
  assert.equal(status.buildSummary?.state, 'FAILED')

  // Verify status bar reflects failing CI on active PR
  const statusBarCalls = host.callsOf('statusBar.update') as { text?: string; tone?: string }[]
  assert.ok(statusBarCalls.length > 0)
  const latestBar = statusBarCalls[statusBarCalls.length - 1]
  assert.equal(latestBar.text, 'BB #42 · CI Failed')
  assert.equal(latestBar.tone, 'danger')

  // Inspect PR detail
  const detail = await worker.request('pr.detail', {
    projectKey: 'CORE',
    repoSlug: 'platform-api',
    prId: 42
  })
  assert.equal(detail.comments.length, 1)
  assert.equal(detail.changes.length, 1)
  assert.equal(detail.existingWorkspaceId, 'ws-1')
  assert.equal(detail.mergeStatus?.canMerge, true)

  // Approve PR
  const reviewed = await worker.request('pr.review', {
    projectKey: 'CORE',
    repoSlug: 'platform-api',
    prId: 42,
    status: 'APPROVED'
  })
  assert.equal(reviewed.pr.myReviewStatus, 'APPROVED')

  // Post comment
  const commented = await worker.request('pr.comment', {
    projectKey: 'CORE',
    repoSlug: 'platform-api',
    prId: 42,
    text: 'Looks good once CI is green!'
  })
  assert.equal(commented.comments.length, 2)

  // Launch agent to fix CI / feedback on existing worktree
  const launch = await worker.request('pr.openWorktree', {
    projectKey: 'CORE',
    repoSlug: 'platform-api',
    prId: 42,
    mode: 'fix'
  })
  assert.equal(launch.workspaceId, 'ws-1')
  assert.equal(launch.terminalId, 'term-99')
  assert.equal(launch.created, false)
  const agentCalls = host.callsOf('agent.launch') as { agent: string; prompt?: string }[]
  assert.equal(agentCalls.length, 1)
  assert.equal(agentCalls[0].agent, 'claude')
  assert.match(agentCalls[0].prompt ?? '', /CI Pipeline/)
  assert.match(agentCalls[0].prompt ?? '', /401 handling/)

  // Merge PR
  const merged = await worker.request('pr.merge', {
    projectKey: 'CORE',
    repoSlug: 'platform-api',
    prId: 42,
    version: 2
  })
  assert.equal(merged.pr.state, 'MERGED')

  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('worker creates a new worktree and launches agent when PR has no local worktree yet', async () => {
  const pr = makeSamplePr({
    id: 88,
    fromRef: {
      id: 'refs/heads/feat/new-branch',
      displayId: 'feat/new-branch',
      latestCommit: 'c888',
      repository: { slug: 'platform-api', name: 'platform-api', project: { key: 'CORE' } }
    }
  })

  const mockFetch: FetchLike = async (input) => {
    const url = String(input)
    if (url.includes('/dashboard/pull-requests')) {
      return jsonResponse({ values: [] }, { headers: { 'x-ausername': 'dev' } })
    }
    if (url.includes('/users/dev')) {
      return jsonResponse({ slug: 'dev', name: 'dev', displayName: 'Dev' })
    }
    if (url.includes('/pull-requests/88/activities')) return jsonResponse({ values: [] })
    if (url.includes('/pull-requests/88/changes')) return jsonResponse({ values: [] })
    if (url.includes('/pull-requests/88')) return jsonResponse(pr)
    if (url.includes('/builds')) return jsonResponse({ values: [] })
    return jsonResponse({}, { status: 404 })
  }

  const host = mockHost({
    settings: {
      baseUrl: 'https://bb.local',
      defaultAgent: 'codex',
      pollIntervalSeconds: 0
    },
    secrets: { 'bitbucket.httpAccessToken': 'pat-xyz' },
    results: {
      'workspace.readContext': null,
      'workspace.list': { workspaces: [], truncated: false },
      'project.list': {
        projects: [
          {
            id: 'proj-core',
            name: 'platform-api',
            kind: 'git',
            hostId: 'local',
            path: '/repos/platform-api'
          }
        ],
        truncated: false
      },
      'workspace.create': { workspaceId: 'ws-new-88', terminalId: 'term-new-88' },
      'statusBar.update': { ok: true }
    }
  })

  const worker = await mountWorker(
    {
      default: createBitbucketWorker({
        fetchImpl: mockFetch,
        detectGitRemoteImpl: async () => 'ssh://git@bb.local:7999/CORE/platform-api.git',
        enablePolling: false
      })
    },
    { host }
  )

  const res = await worker.request('pr.openWorktree', {
    projectKey: 'CORE',
    repoSlug: 'platform-api',
    prId: 88,
    mode: 'review'
  })

  assert.equal(res.created, true)
  assert.equal(res.workspaceId, 'ws-new-88')
  assert.equal(res.terminalId, 'term-new-88')
  const createCalls = host.callsOf('workspace.create') as {
    projectId: string
    name: string
    baseBranch: string
    agent: string
  }[]
  assert.equal(createCalls.length, 1)
  assert.equal(createCalls[0].projectId, 'proj-core')
  assert.equal(createCalls[0].name, 'pr-88-feat-new-branch')
  assert.equal(createCalls[0].baseBranch, 'feat/new-branch')
  assert.equal(createCalls[0].agent, 'codex')
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})
