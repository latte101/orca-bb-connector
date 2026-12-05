export type BitbucketUser = {
  slug: string
  name: string
  displayName: string
  emailAddress?: string
}

export type BitbucketServerInfo = {
  version: string
  displayName: string
  currentUser: BitbucketUser | null
}

export type ReviewStatus = 'APPROVED' | 'UNAPPROVED' | 'NEEDS_WORK'

export type BitbucketReviewer = {
  user: BitbucketUser
  role: 'REVIEWER' | 'AUTHOR' | 'PARTICIPANT'
  approved: boolean
  status: ReviewStatus
}

export type BuildState = 'SUCCESSFUL' | 'FAILED' | 'INPROGRESS' | 'CANCELLED' | 'UNKNOWN'

export type BitbucketBuild = {
  state: BuildState
  key: string
  name: string
  url: string
  description: string
  dateAdded: number
}

export type BuildSummary = {
  total: number
  successful: number
  failed: number
  inProgress: number
  state: 'SUCCESSFUL' | 'FAILED' | 'INPROGRESS' | 'NONE'
}

export type PullRequestState = 'OPEN' | 'MERGED' | 'DECLINED'

export type BitbucketPullRequest = {
  id: number
  version: number
  title: string
  description: string
  state: PullRequestState
  open: boolean
  locked: boolean
  createdDate: number
  updatedDate: number
  projectKey: string
  repoSlug: string
  repoName: string
  fromBranch: string
  fromCommit: string
  toBranch: string
  toCommit: string
  author: BitbucketUser
  reviewers: BitbucketReviewer[]
  commentCount: number
  taskCount: number
  url: string
  myReviewStatus: ReviewStatus | null
  buildSummary?: BuildSummary
}

export type BitbucketComment = {
  id: number
  text: string
  author: BitbucketUser
  createdDate: number
  updatedDate: number
  parentId?: number
  path?: string
  line?: number
  severity?: 'NORMAL' | 'BLOCKER'
  state?: 'OPEN' | 'RESOLVED'
  replies: BitbucketComment[]
}

export type BitbucketChangedFile = {
  path: string
  type: 'ADD' | 'MODIFY' | 'DELETE' | 'MOVE' | 'COPY' | 'UNKNOWN'
  srcPath?: string
}

export type MergeStrategyId = 'default' | 'merge-commit' | 'squash' | 'fast-forward' | 'rebase-no-ff' | 'rebase-ff-only'

export type BitbucketMergeStatus = {
  canMerge: boolean
  conflicted: boolean
  outcome: string
  vetoes: { summaryMessage: string; detailedMessage: string }[]
}

export function extractJiraKeys(text: string): string[] {
  const matches = text.match(/\b[A-Z][A-Z0-9_]+-\d+\b/g) ?? []
  return [...new Set(matches)]
}

export type BitbucketBranch = {
  id: string
  displayId: string
  isDefault: boolean
  latestCommit: string
}

export type BitbucketConfig = {
  baseUrl: string
  token: string
}

export type FetchLike = typeof fetch

export class BitbucketError extends Error {
  readonly status: number
  readonly code: string

  constructor(message: string, status: number, code = 'action_failed') {
    super(message)
    this.name = 'BitbucketError'
    this.status = status
    this.code = code
  }
}

export function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '')
  if (!trimmed) return ''
  try {
    const url = new URL(trimmed)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
    return `${url.origin}${url.pathname.replace(/\/+$/, '')}`
  } catch {
    return ''
  }
}

export function summarizeBuilds(builds: readonly BitbucketBuild[]): BuildSummary {
  if (builds.length === 0) {
    return { total: 0, successful: 0, failed: 0, inProgress: 0, state: 'NONE' }
  }
  let successful = 0
  let failed = 0
  let inProgress = 0
  for (const build of builds) {
    if (build.state === 'SUCCESSFUL') successful++
    else if (build.state === 'FAILED' || build.state === 'CANCELLED') failed++
    else if (build.state === 'INPROGRESS') inProgress++
  }
  const state: BuildSummary['state'] =
    failed > 0
      ? 'FAILED'
      : inProgress > 0
        ? 'INPROGRESS'
        : successful > 0
          ? 'SUCCESSFUL'
          : 'NONE'
  return { total: builds.length, successful, failed, inProgress, state }
}

type RawRecord = Record<string, unknown>

function asRecord(value: unknown): RawRecord {
  return value && typeof value === 'object' ? (value as RawRecord) : {}
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function parseUser(raw: unknown): BitbucketUser {
  const obj = asRecord(raw)
  const name = asString(obj.name) || asString(obj.slug) || 'unknown'
  const slug = asString(obj.slug) || name
  const displayName = asString(obj.displayName) || name
  const emailAddress = asString(obj.emailAddress)
  return emailAddress ? { slug, name, displayName, emailAddress } : { slug, name, displayName }
}

function normalizeReviewStatus(raw: unknown, approved: boolean): ReviewStatus {
  if (raw === 'APPROVED' || raw === 'NEEDS_WORK' || raw === 'UNAPPROVED') return raw
  return approved ? 'APPROVED' : 'UNAPPROVED'
}

function parseReviewer(raw: unknown): BitbucketReviewer {
  const obj = asRecord(raw)
  const approved = Boolean(obj.approved)
  const roleRaw = asString(obj.role)
  const role: BitbucketReviewer['role'] =
    roleRaw === 'AUTHOR' || roleRaw === 'PARTICIPANT' ? roleRaw : 'REVIEWER'
  return {
    user: parseUser(obj.user),
    role,
    approved,
    status: normalizeReviewStatus(obj.status, approved)
  }
}

function parsePullRequest(
  raw: unknown,
  baseUrl: string,
  currentUserSlug?: string
): BitbucketPullRequest {
  const obj = asRecord(raw)
  const fromRef = asRecord(obj.fromRef)
  const toRef = asRecord(obj.toRef)
  const toRepo = asRecord(toRef.repository)
  const fromRepo = asRecord(fromRef.repository)
  const repo = Object.keys(toRepo).length > 0 ? toRepo : fromRepo
  const project = asRecord(repo.project)
  const properties = asRecord(obj.properties)
  const links = asRecord(obj.links)
  const selfLinks = asArray(links.self)
  const selfHref = asString(asRecord(selfLinks[0]).href)

  const id = asNumber(obj.id)
  const projectKey = asString(project.key)
  const repoSlug = asString(repo.slug)
  const repoName = asString(repo.name) || repoSlug

  const stateRaw = asString(obj.state)
  const state: PullRequestState =
    stateRaw === 'MERGED' || stateRaw === 'DECLINED' ? stateRaw : 'OPEN'

  const authorWrap = asRecord(obj.author)
  const author = parseUser(authorWrap.user ?? authorWrap)
  const reviewers = asArray(obj.reviewers).map(parseReviewer)
  const participants = asArray(obj.participants).map(parseReviewer)

  let myReviewStatus: ReviewStatus | null = null
  if (currentUserSlug) {
    const lower = currentUserSlug.toLowerCase()
    const match =
      reviewers.find(
        (r) => r.user.slug.toLowerCase() === lower || r.user.name.toLowerCase() === lower
      ) ??
      participants.find(
        (p) => p.user.slug.toLowerCase() === lower || p.user.name.toLowerCase() === lower
      )
    if (match) myReviewStatus = match.status
  }

  const fallbackUrl =
    baseUrl && projectKey && repoSlug && id
      ? `${baseUrl}/projects/${encodeURIComponent(projectKey)}/repos/${encodeURIComponent(repoSlug)}/pull-requests/${id}`
      : ''

  return {
    id,
    version: asNumber(obj.version),
    title: asString(obj.title),
    description: asString(obj.description),
    state,
    open: obj.open !== undefined ? Boolean(obj.open) : state === 'OPEN',
    locked: Boolean(obj.locked),
    createdDate: asNumber(obj.createdDate),
    updatedDate: asNumber(obj.updatedDate) || asNumber(obj.createdDate),
    projectKey,
    repoSlug,
    repoName,
    fromBranch: asString(fromRef.displayId) || asString(fromRef.id).replace(/^refs\/heads\//, ''),
    fromCommit: asString(fromRef.latestCommit),
    toBranch: asString(toRef.displayId) || asString(toRef.id).replace(/^refs\/heads\//, ''),
    toCommit: asString(toRef.latestCommit),
    author,
    reviewers,
    commentCount: asNumber(properties.commentCount),
    taskCount: asNumber(properties.openTaskCount),
    url: selfHref || fallbackUrl,
    myReviewStatus
  }
}

function parseComment(
  raw: unknown,
  parentId?: number,
  anchorPath?: string,
  anchorLine?: number
): BitbucketComment {
  const obj = asRecord(raw)
  const id = asNumber(obj.id)
  const severityRaw = asString(obj.severity)
  const stateRaw = asString(obj.state)
  const anchor = asRecord(obj.anchor)
  const path = asString(anchor.path) || anchorPath
  const line = typeof anchor.line === 'number' ? anchor.line : anchorLine

  const comment: BitbucketComment = {
    id,
    text: asString(obj.text),
    author: parseUser(obj.author),
    createdDate: asNumber(obj.createdDate),
    updatedDate: asNumber(obj.updatedDate) || asNumber(obj.createdDate),
    replies: asArray(obj.comments).map((child) => parseComment(child, id, path, line))
  }
  if (parentId !== undefined) comment.parentId = parentId
  if (path) comment.path = path
  if (line !== undefined) comment.line = line
  if (severityRaw === 'BLOCKER' || severityRaw === 'NORMAL') comment.severity = severityRaw
  if (stateRaw === 'OPEN' || stateRaw === 'RESOLVED') comment.state = stateRaw
  return comment
}

function parseBuild(raw: unknown): BitbucketBuild {
  const obj = asRecord(raw)
  const stateRaw = asString(obj.state).toUpperCase()
  const state: BuildState =
    stateRaw === 'SUCCESSFUL' ||
    stateRaw === 'FAILED' ||
    stateRaw === 'INPROGRESS' ||
    stateRaw === 'CANCELLED'
      ? stateRaw
      : 'UNKNOWN'
  return {
    state,
    key: asString(obj.key) || asString(obj.id),
    name: asString(obj.name) || asString(obj.key) || 'Build',
    url: asString(obj.url),
    description: asString(obj.description),
    dateAdded: asNumber(obj.dateAdded) || asNumber(obj.buildDate) || asNumber(obj.updatedDate)
  }
}

function parseChangedFile(raw: unknown): BitbucketChangedFile {
  const obj = asRecord(raw)
  const pathObj = asRecord(obj.path)
  const srcPathObj = asRecord(obj.srcPath)
  const path = asString(pathObj.toString) || asArray(pathObj.components).map(String).join('/')
  const srcPath =
    asString(srcPathObj.toString) || asArray(srcPathObj.components).map(String).join('/')
  const typeRaw = asString(obj.type).toUpperCase()
  const type: BitbucketChangedFile['type'] =
    typeRaw === 'ADD' ||
    typeRaw === 'MODIFY' ||
    typeRaw === 'DELETE' ||
    typeRaw === 'MOVE' ||
    typeRaw === 'COPY'
      ? typeRaw
      : 'UNKNOWN'
  return srcPath ? { path, type, srcPath } : { path, type }
}

function extractApiErrorMessage(body: unknown, fallback: string): string {
  const obj = asRecord(body)
  const errors = asArray(obj.errors)
  if (errors.length > 0) {
    const first = asRecord(errors[0])
    const msg = asString(first.message)
    if (msg) return msg
  }
  const message = asString(obj.message)
  return message || fallback
}

export class BitbucketClient {
  readonly baseUrl: string
  private readonly token: string
  private readonly fetchImpl: FetchLike
  private cachedUser: BitbucketUser | null | undefined = undefined

  constructor(config: BitbucketConfig, fetchImpl: FetchLike = globalThis.fetch) {
    const normalized = normalizeBaseUrl(config.baseUrl)
    if (!normalized) {
      throw new BitbucketError('Bitbucket Server URL is required (e.g. https://bitbucket.example.com).', 0, 'invalid_params')
    }
    if (!config.token.trim()) {
      throw new BitbucketError('Bitbucket HTTP Access Token is required.', 0, 'invalid_params')
    }
    this.baseUrl = normalized
    this.token = config.token.trim()
    this.fetchImpl = fetchImpl
  }

  private async requestJson<T = unknown>(
    path: string,
    init?: { method?: string; body?: unknown; query?: Record<string, string | number | undefined> }
  ): Promise<{ data: T; headers: Headers }> {
    const url = new URL(`${this.baseUrl}${path}`)
    if (init?.query) {
      for (const [k, v] of Object.entries(init.query)) {
        if (v !== undefined && v !== '') url.searchParams.set(k, String(v))
      }
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.token}`,
      Accept: 'application/json'
    }
    let bodyStr: string | undefined
    if (init?.body !== undefined) {
      headers['Content-Type'] = 'application/json'
      bodyStr = JSON.stringify(init.body)
    }

    let response: Response
    try {
      response = await this.fetchImpl(url.toString(), {
        method: init?.method ?? 'GET',
        headers,
        body: bodyStr
      })
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      throw new BitbucketError(
        `Unable to reach Bitbucket at ${this.baseUrl}: ${detail}`,
        0,
        'unavailable'
      )
    }

    const text = await response.text()
    let parsed: unknown = null
    if (text) {
      try {
        parsed = JSON.parse(text)
      } catch {
        parsed = null
      }
    }

    if (!response.ok) {
      const fallback =
        response.status === 401
          ? 'Authentication failed (401). Check your Bitbucket HTTP Access Token.'
          : response.status === 403
            ? 'Access denied (403). Your token may lack permission for this repository or action.'
            : response.status === 404
              ? `Bitbucket resource not found (404): ${path}`
              : `Bitbucket API error (${response.status} ${response.statusText})`
      const message = extractApiErrorMessage(parsed, fallback)
      const code =
        response.status === 401 || response.status === 403
          ? 'not_permitted'
          : response.status === 409
            ? 'conflict'
            : response.status === 429
              ? 'rate_limited'
              : 'action_failed'
      throw new BitbucketError(message, response.status, code)
    }

    return { data: parsed as T, headers: response.headers }
  }

  private repoPath(projectKey: string, repoSlug: string): string {
    return `/rest/api/1.0/projects/${encodeURIComponent(projectKey)}/repos/${encodeURIComponent(repoSlug)}`
  }

  async getCurrentUser(forceRefresh = false): Promise<BitbucketUser | null> {
    if (!forceRefresh && this.cachedUser !== undefined) return this.cachedUser

    // Dashboard PR endpoint requires authentication and reliably includes X-AUSERNAME on Bitbucket DC.
    const { headers } = await this.requestJson('/rest/api/1.0/dashboard/pull-requests', {
      query: { limit: 1 }
    })
    const rawUsername = headers.get('x-ausername') ?? headers.get('X-AUSERNAME')
    if (!rawUsername) {
      this.cachedUser = null
      return null
    }
    const decoded = decodeURIComponent(rawUsername).trim()
    if (!decoded || decoded === 'anonymous') {
      this.cachedUser = null
      return null
    }

    try {
      const userRes = await this.requestJson(`/rest/api/1.0/users/${encodeURIComponent(decoded)}`)
      this.cachedUser = parseUser(userRes.data)
      return this.cachedUser
    } catch {
      this.cachedUser = { slug: decoded, name: decoded, displayName: decoded }
      return this.cachedUser
    }
  }

  async testConnection(): Promise<BitbucketServerInfo> {
    const [{ data: props }, currentUser] = await Promise.all([
      this.requestJson('/rest/api/1.0/application-properties'),
      this.getCurrentUser(true)
    ])
    const obj = asRecord(props)
    return {
      version: asString(obj.version) || 'unknown',
      displayName: asString(obj.displayName) || 'Bitbucket Data Center',
      currentUser
    }
  }

  async listDashboardPullRequests(options?: {
    state?: PullRequestState | 'ALL'
    role?: 'AUTHOR' | 'REVIEWER' | 'PARTICIPANT'
    limit?: number
  }): Promise<BitbucketPullRequest[]> {
    const user = await this.getCurrentUser().catch(() => null)
    const stateParam = options?.state && options.state !== 'ALL' ? options.state : undefined
    const { data } = await this.requestJson('/rest/api/1.0/dashboard/pull-requests', {
      query: {
        state: stateParam,
        role: options?.role,
        limit: options?.limit ?? 50
      }
    })
    return asArray(asRecord(data).values).map((item) =>
      parsePullRequest(item, this.baseUrl, user?.slug)
    )
  }

  async listRepoPullRequests(
    projectKey: string,
    repoSlug: string,
    options?: {
      state?: PullRequestState | 'ALL'
      limit?: number
      at?: string
      direction?: 'INCOMING' | 'OUTGOING'
    }
  ): Promise<BitbucketPullRequest[]> {
    const user = await this.getCurrentUser().catch(() => null)
    const { data } = await this.requestJson(`${this.repoPath(projectKey, repoSlug)}/pull-requests`, {
      query: {
        state: options?.state ?? 'OPEN',
        limit: options?.limit ?? 50,
        at: options?.at,
        direction: options?.direction
      }
    })
    return asArray(asRecord(data).values).map((item) =>
      parsePullRequest(item, this.baseUrl, user?.slug)
    )
  }

  async findPullRequestForBranch(
    projectKey: string,
    repoSlug: string,
    branch: string
  ): Promise<BitbucketPullRequest | null> {
    const cleanBranch = branch.replace(/^refs\/heads\//, '').trim()
    if (!cleanBranch) return null

    const exact = await this.listRepoPullRequests(projectKey, repoSlug, {
      at: `refs/heads/${cleanBranch}`,
      direction: 'OUTGOING',
      state: 'OPEN',
      limit: 5
    })
    if (exact.length > 0) return exact[0]

    const openPrs = await this.listRepoPullRequests(projectKey, repoSlug, {
      state: 'OPEN',
      limit: 50
    })
    return openPrs.find((pr) => pr.fromBranch === cleanBranch) ?? null
  }

  async getPullRequest(
    projectKey: string,
    repoSlug: string,
    prId: number
  ): Promise<BitbucketPullRequest> {
    const user = await this.getCurrentUser().catch(() => null)
    const { data } = await this.requestJson(
      `${this.repoPath(projectKey, repoSlug)}/pull-requests/${prId}`
    )
    return parsePullRequest(data, this.baseUrl, user?.slug)
  }

  async getPullRequestComments(
    projectKey: string,
    repoSlug: string,
    prId: number
  ): Promise<BitbucketComment[]> {
    const { data } = await this.requestJson(
      `${this.repoPath(projectKey, repoSlug)}/pull-requests/${prId}/activities`,
      { query: { limit: 100 } }
    )
    const comments: BitbucketComment[] = []
    for (const rawActivity of asArray(asRecord(data).values)) {
      const activity = asRecord(rawActivity)
      if (asString(activity.action) === 'COMMENTED' && activity.comment) {
        const anchor = asRecord(activity.commentAnchor)
        const path = asString(anchor.path) || undefined
        const line = typeof anchor.line === 'number' ? anchor.line : undefined
        comments.push(parseComment(activity.comment, undefined, path, line))
      }
    }
    return comments
  }

  async getPullRequestChanges(
    projectKey: string,
    repoSlug: string,
    prId: number
  ): Promise<BitbucketChangedFile[]> {
    const { data } = await this.requestJson(
      `${this.repoPath(projectKey, repoSlug)}/pull-requests/${prId}/changes`,
      { query: { limit: 200 } }
    )
    return asArray(asRecord(data).values)
      .map(parseChangedFile)
      .filter((file) => Boolean(file.path))
  }

  async getPullRequestFileDiff(
    projectKey: string,
    repoSlug: string,
    prId: number,
    filePath: string
  ): Promise<string> {
    const encodedPath = filePath
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/')
    const { data } = await this.requestJson(
      `${this.repoPath(projectKey, repoSlug)}/pull-requests/${prId}/diff/${encodedPath}`,
      { query: { contextLines: 3, withComments: 'false' } }
    )
    const obj = asRecord(data)
    const diffs = asArray(obj.diffs)
    if (diffs.length === 0) return '(No textual diff available — binary or empty change)'

    const lines: string[] = []
    for (const rawDiff of diffs) {
      const diff = asRecord(rawDiff)
      const src = asString(asRecord(diff.source).toString) || '/dev/null'
      const dst = asString(asRecord(diff.destination).toString) || '/dev/null'
      lines.push(`--- a/${src}`)
      lines.push(`+++ b/${dst}`)
      for (const rawHunk of asArray(diff.hunks)) {
        const hunk = asRecord(rawHunk)
        lines.push(
          `@@ -${asNumber(hunk.sourceLine)},${asNumber(hunk.sourceSpan)} +${asNumber(hunk.destinationLine)},${asNumber(hunk.destinationSpan)} @@`
        )
        for (const rawSeg of asArray(hunk.segments)) {
          const seg = asRecord(rawSeg)
          const segType = asString(seg.type)
          const prefix = segType === 'ADDED' ? '+' : segType === 'REMOVED' ? '-' : ' '
          for (const rawLine of asArray(seg.lines)) {
            lines.push(`${prefix}${asString(asRecord(rawLine).line)}`)
          }
        }
      }
    }
    return lines.join('\n')
  }

  async getMergeStatus(
    projectKey: string,
    repoSlug: string,
    prId: number
  ): Promise<BitbucketMergeStatus> {
    const { data } = await this.requestJson(
      `${this.repoPath(projectKey, repoSlug)}/pull-requests/${prId}/merge`
    )
    const obj = asRecord(data)
    return {
      canMerge: Boolean(obj.canMerge),
      conflicted: Boolean(obj.conflicted),
      outcome: asString(obj.outcome),
      vetoes: asArray(obj.vetoes).map((v) => {
        const veto = asRecord(v)
        return {
          summaryMessage: asString(veto.summaryMessage),
          detailedMessage: asString(veto.detailedMessage)
        }
      })
    }
  }

  async getCommitBuilds(
    projectKey: string,
    repoSlug: string,
    commitId: string
  ): Promise<BitbucketBuild[]> {
    if (!commitId) return []

    // Try Bitbucket DC 7.14+ repo-scoped builds API first, then fallback to universal build-status 1.0 API.
    try {
      const { data } = await this.requestJson(
        `${this.repoPath(projectKey, repoSlug)}/commits/${encodeURIComponent(commitId)}/builds`,
        { query: { limit: 50 } }
      )
      const builds = asArray(asRecord(data).values).map(parseBuild)
      if (builds.length > 0) return builds
    } catch {
      // Fallback below for older Bitbucket Server versions.
    }

    try {
      const { data } = await this.requestJson(
        `/rest/build-status/1.0/commits/${encodeURIComponent(commitId)}`,
        { query: { limit: 50 } }
      )
      return asArray(asRecord(data).values).map(parseBuild)
    } catch {
      return []
    }
  }

  async setReviewerStatus(
    projectKey: string,
    repoSlug: string,
    prId: number,
    status: ReviewStatus
  ): Promise<BitbucketReviewer> {
    const user = await this.getCurrentUser()
    if (!user) {
      throw new BitbucketError(
        'Could not determine authenticated Bitbucket user for review action.',
        0,
        'action_failed'
      )
    }
    const { data } = await this.requestJson(
      `${this.repoPath(projectKey, repoSlug)}/pull-requests/${prId}/participants/${encodeURIComponent(user.slug)}`,
      {
        method: 'PUT',
        body: {
          user: { name: user.name },
          approved: status === 'APPROVED',
          status
        }
      }
    )
    return parseReviewer(data)
  }

  async addComment(
    projectKey: string,
    repoSlug: string,
    prId: number,
    text: string,
    options?: { parentId?: number; path?: string; line?: number; lineType?: 'ADDED' | 'REMOVED' | 'CONTEXT' }
  ): Promise<BitbucketComment> {
    const trimmed = text.trim()
    if (!trimmed) {
      throw new BitbucketError('Comment text cannot be empty.', 0, 'invalid_params')
    }
    const payload: Record<string, unknown> = { text: trimmed }
    if (options?.parentId !== undefined) payload.parent = { id: options.parentId }
    if (options?.path) {
      payload.anchor = {
        path: options.path,
        fileType: options.lineType === 'REMOVED' ? 'FROM' : 'TO',
        ...(options.line !== undefined
          ? { line: options.line, lineType: options.lineType ?? 'ADDED' }
          : {})
      }
    }
    const { data } = await this.requestJson(
      `${this.repoPath(projectKey, repoSlug)}/pull-requests/${prId}/comments`,
      { method: 'POST', body: payload }
    )
    return parseComment(data, options?.parentId, options?.path, options?.line)
  }

  async updatePullRequest(
    projectKey: string,
    repoSlug: string,
    prId: number,
    input: { version: number; title: string; description: string }
  ): Promise<BitbucketPullRequest> {
    const title = input.title.trim()
    if (!title) throw new BitbucketError('Pull request title cannot be empty.', 0, 'invalid_params')
    const user = await this.getCurrentUser().catch(() => null)
    const { data } = await this.requestJson(
      `${this.repoPath(projectKey, repoSlug)}/pull-requests/${prId}`,
      {
        method: 'PUT',
        body: {
          version: input.version,
          title,
          description: input.description
        }
      }
    )
    return parsePullRequest(data, this.baseUrl, user?.slug)
  }

  async declinePullRequest(
    projectKey: string,
    repoSlug: string,
    prId: number,
    version: number
  ): Promise<BitbucketPullRequest> {
    const user = await this.getCurrentUser().catch(() => null)
    const { data } = await this.requestJson(
      `${this.repoPath(projectKey, repoSlug)}/pull-requests/${prId}/decline`,
      { method: 'POST', query: { version }, body: { version } }
    )
    return parsePullRequest(data, this.baseUrl, user?.slug)
  }

  async reopenPullRequest(
    projectKey: string,
    repoSlug: string,
    prId: number,
    version: number
  ): Promise<BitbucketPullRequest> {
    const user = await this.getCurrentUser().catch(() => null)
    const { data } = await this.requestJson(
      `${this.repoPath(projectKey, repoSlug)}/pull-requests/${prId}/reopen`,
      { method: 'POST', query: { version }, body: { version } }
    )
    return parsePullRequest(data, this.baseUrl, user?.slug)
  }

  async mergePullRequest(
    projectKey: string,
    repoSlug: string,
    prId: number,
    version: number,
    options?: { strategyId?: MergeStrategyId; message?: string }
  ): Promise<BitbucketPullRequest> {
    const user = await this.getCurrentUser().catch(() => null)
    const body: Record<string, unknown> = { version }
    if (options?.strategyId && options.strategyId !== 'default') {
      body.strategyId = options.strategyId
    }
    if (options?.message?.trim()) {
      body.message = options.message.trim()
    }
    const { data } = await this.requestJson(
      `${this.repoPath(projectKey, repoSlug)}/pull-requests/${prId}/merge`,
      {
        method: 'POST',
        query: { version },
        body
      }
    )
    return parsePullRequest(data, this.baseUrl, user?.slug)
  }

  async listBranches(
    projectKey: string,
    repoSlug: string,
    filterText?: string
  ): Promise<BitbucketBranch[]> {
    const { data } = await this.requestJson(`${this.repoPath(projectKey, repoSlug)}/branches`, {
      query: { filterText, limit: 50 }
    })
    return asArray(asRecord(data).values).map((raw) => {
      const obj = asRecord(raw)
      return {
        id: asString(obj.id),
        displayId: asString(obj.displayId),
        isDefault: Boolean(obj.isDefault),
        latestCommit: asString(obj.latestCommit)
      }
    })
  }

  async getDefaultBranch(projectKey: string, repoSlug: string): Promise<BitbucketBranch | null> {
    try {
      const { data } = await this.requestJson(
        `${this.repoPath(projectKey, repoSlug)}/branches/default`
      )
      const obj = asRecord(data)
      const displayId = asString(obj.displayId)
      if (!displayId) return null
      return {
        id: asString(obj.id) || `refs/heads/${displayId}`,
        displayId,
        isDefault: true,
        latestCommit: asString(obj.latestCommit)
      }
    } catch {
      return null
    }
  }

  async createPullRequest(
    projectKey: string,
    repoSlug: string,
    input: {
      title: string
      description?: string
      fromBranch: string
      toBranch: string
      reviewers?: string[]
    }
  ): Promise<BitbucketPullRequest> {
    const title = input.title.trim()
    if (!title) throw new BitbucketError('Pull request title is required.', 0, 'invalid_params')
    const fromBranch = input.fromBranch.replace(/^refs\/heads\//, '').trim()
    const toBranch = input.toBranch.replace(/^refs\/heads\//, '').trim()
    if (!fromBranch || !toBranch) {
      throw new BitbucketError('Source and target branches are required.', 0, 'invalid_params')
    }

    const repoDescriptor = {
      slug: repoSlug,
      project: { key: projectKey }
    }

    const body: Record<string, unknown> = {
      title,
      description: input.description ?? '',
      state: 'OPEN',
      open: true,
      closed: false,
      fromRef: {
        id: `refs/heads/${fromBranch}`,
        repository: repoDescriptor
      },
      toRef: {
        id: `refs/heads/${toBranch}`,
        repository: repoDescriptor
      }
    }

    const reviewerNames = (input.reviewers ?? []).map((r) => r.trim()).filter(Boolean)
    if (reviewerNames.length > 0) {
      body.reviewers = reviewerNames.map((name) => ({ user: { name } }))
    }

    const user = await this.getCurrentUser().catch(() => null)
    const { data } = await this.requestJson(`${this.repoPath(projectKey, repoSlug)}/pull-requests`, {
      method: 'POST',
      body
    })
    return parsePullRequest(data, this.baseUrl, user?.slug)
  }
}
