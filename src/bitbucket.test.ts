import { assert, test } from 'orca/testing'
import { BitbucketClient, normalizeBaseUrl, summarizeBuilds, type FetchLike } from './bitbucket.ts'

function jsonResponse(body: unknown, init?: { status?: number; headers?: Record<string, string> }) {
  return new Response(JSON.stringify(body), {
    status: init?.status ?? 200,
    headers: {
      'content-type': 'application/json',
      ...(init?.headers ?? {})
    }
  })
}

test('normalizes base URLs and rejects invalid protocols', () => {
  assert.equal(normalizeBaseUrl('https://bitbucket.example.com/bitbucket///'), 'https://bitbucket.example.com/bitbucket')
  assert.equal(normalizeBaseUrl('ftp://bitbucket.example.com'), '')
  assert.equal(normalizeBaseUrl('not-a-url'), '')
})

test('authenticates with Bearer token, resolves current user, and queries PR + builds', async () => {
  const calls: { url: string; method: string; auth: string | null }[] = []

  const mockFetch: FetchLike = async (input, init) => {
    const url = String(input)
    const headers = new Headers(init?.headers)
    calls.push({ url, method: init?.method ?? 'GET', auth: headers.get('authorization') })

    if (url.includes('/rest/api/1.0/application-properties')) {
      return jsonResponse({ version: '8.19.2', displayName: 'Bitbucket Data Center' })
    }
    if (url.includes('/rest/api/1.0/dashboard/pull-requests')) {
      return jsonResponse(
        {
          values: [
            {
              id: 12,
              version: 3,
              title: 'Add Bitbucket DC support',
              description: 'Implements connector',
              state: 'OPEN',
              open: true,
              createdDate: 1700000000000,
              updatedDate: 1700000100000,
              fromRef: {
                id: 'refs/heads/feat/bitbucket',
                displayId: 'feat/bitbucket',
                latestCommit: 'abc123',
                repository: { slug: 'orca-ext', name: 'orca-ext', project: { key: 'ENG' } }
              },
              toRef: {
                id: 'refs/heads/main',
                displayId: 'main',
                latestCommit: 'def456',
                repository: { slug: 'orca-ext', name: 'orca-ext', project: { key: 'ENG' } }
              },
              author: { user: { slug: 'alice', name: 'alice', displayName: 'Alice Smith' } },
              reviewers: [
                {
                  user: { slug: 'bob', name: 'bob', displayName: 'Bob Jones' },
                  role: 'REVIEWER',
                  approved: true,
                  status: 'APPROVED'
                }
              ],
              properties: { commentCount: 2, openTaskCount: 1 },
              links: { self: [{ href: 'https://bb.internal/projects/ENG/repos/orca-ext/pull-requests/12' }] }
            }
          ]
        },
        { headers: { 'x-ausername': 'bob' } }
      )
    }
    if (url.includes('/rest/api/1.0/users/bob')) {
      return jsonResponse({ slug: 'bob', name: 'bob', displayName: 'Bob Jones' })
    }
    if (url.includes('/commits/abc123/builds')) {
      return jsonResponse({ errors: [{ message: 'Not supported' }] }, { status: 404 })
    }
    if (url.includes('/rest/build-status/1.0/commits/abc123')) {
      return jsonResponse({
        values: [
          {
            state: 'SUCCESSFUL',
            key: 'unit-tests',
            name: 'Unit Tests',
            url: 'https://ci.internal/job/1',
            description: 'All 42 tests passed',
            dateAdded: 1700000200000
          },
          {
            state: 'FAILED',
            key: 'lint',
            name: 'ESLint',
            url: 'https://ci.internal/job/2',
            description: '1 warning',
            dateAdded: 1700000250000
          }
        ]
      })
    }
    return jsonResponse({}, { status: 404 })
  }

  const client = new BitbucketClient(
    { baseUrl: 'https://bb.internal/', token: 'secret-pat-123' },
    mockFetch
  )

  const info = await client.testConnection()
  assert.equal(info.version, '8.19.2')
  assert.equal(info.currentUser?.slug, 'bob')
  assert.equal(info.currentUser?.displayName, 'Bob Jones')
  assert.ok(calls.every((c) => c.auth === 'Bearer secret-pat-123'))

  const prs = await client.listDashboardPullRequests({ state: 'OPEN', role: 'REVIEWER' })
  assert.equal(prs.length, 1)
  assert.equal(prs[0].id, 12)
  assert.equal(prs[0].myReviewStatus, 'APPROVED')
  assert.equal(prs[0].projectKey, 'ENG')
  assert.equal(prs[0].repoSlug, 'orca-ext')

  // Verifies fallback from DC 7.14+ /builds to universal /rest/build-status/1.0/commits/{id}
  const builds = await client.getCommitBuilds('ENG', 'orca-ext', 'abc123')
  assert.equal(builds.length, 2)
  const summary = summarizeBuilds(builds)
  assert.equal(summary.state, 'FAILED')
  assert.equal(summary.successful, 1)
  assert.equal(summary.failed, 1)
})
