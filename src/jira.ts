import { normalizeBaseUrl, type FetchLike } from './bitbucket.ts'

export type JiraUser = {
  name: string
  key: string
  displayName: string
  emailAddress?: string
}

export type JiraServerInfo = {
  version: string
  serverTitle: string
  currentUser: JiraUser | null
}

export type JiraIssueSummary = {
  key: string
  summary: string
  status: string
  issueType: string
  url: string
}

export type JiraConfig = {
  baseUrl: string
  token: string
}

export class JiraError extends Error {
  readonly status: number
  readonly code: string

  constructor(message: string, status: number, code = 'action_failed') {
    super(message)
    this.name = 'JiraError'
    this.status = status
    this.code = code
  }
}

type RawRecord = Record<string, unknown>

function asRecord(value: unknown): RawRecord {
  return value && typeof value === 'object' ? (value as RawRecord) : {}
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function parseJiraUser(raw: unknown): JiraUser {
  const obj = asRecord(raw)
  const name = asString(obj.name) || asString(obj.key) || 'unknown'
  const key = asString(obj.key) || name
  const displayName = asString(obj.displayName) || name
  const emailAddress = asString(obj.emailAddress)
  return emailAddress ? { name, key, displayName, emailAddress } : { name, key, displayName }
}

function extractJiraError(body: unknown, fallback: string): string {
  const obj = asRecord(body)
  const messages = asArray(obj.errorMessages).filter((m): m is string => typeof m === 'string' && m.length > 0)
  if (messages.length > 0) return messages.join('; ')
  const errors = asRecord(obj.errors)
  const errorEntries = Object.entries(errors)
    .filter(([, v]) => typeof v === 'string' && v.length > 0)
    .map(([k, v]) => `${k}: ${String(v)}`)
  if (errorEntries.length > 0) return errorEntries.join('; ')
  return fallback
}

export class JiraClient {
  readonly baseUrl: string
  private readonly token: string
  private readonly fetchImpl: FetchLike

  constructor(config: JiraConfig, fetchImpl: FetchLike = globalThis.fetch) {
    const normalized = normalizeBaseUrl(config.baseUrl)
    if (!normalized) {
      throw new JiraError('Jira Server URL is required (e.g. https://jira.example.com).', 0, 'invalid_params')
    }
    if (!config.token.trim()) {
      throw new JiraError('Jira Personal Access Token is required.', 0, 'invalid_params')
    }
    this.baseUrl = normalized
    this.token = config.token.trim()
    this.fetchImpl = fetchImpl
  }

  private async requestJson<T = unknown>(
    path: string,
    init?: { method?: string; body?: unknown }
  ): Promise<T> {
    const url = `${this.baseUrl}${path}`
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
      response = await this.fetchImpl(url, {
        method: init?.method ?? 'GET',
        headers,
        body: bodyStr
      })
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      throw new JiraError(`Unable to reach Jira at ${this.baseUrl}: ${detail}`, 0, 'unavailable')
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
          ? 'Jira authentication failed (401). Check your Personal Access Token.'
          : response.status === 403
            ? 'Jira access denied (403). Your token lacks permission for this action.'
            : `Jira API error (${response.status} ${response.statusText})`
      const code =
        response.status === 401 || response.status === 403
          ? 'not_permitted'
          : response.status === 429
            ? 'rate_limited'
            : 'action_failed'
      throw new JiraError(extractJiraError(parsed, fallback), response.status, code)
    }

    return parsed as T
  }

  async testConnection(): Promise<JiraServerInfo> {
    const [myself, serverInfo] = await Promise.all([
      this.requestJson('/rest/api/2/myself'),
      this.requestJson('/rest/api/2/serverInfo').catch(() => ({}))
    ])
    const infoObj = asRecord(serverInfo)
    return {
      version: asString(infoObj.version) || 'unknown',
      serverTitle: asString(infoObj.serverTitle) || 'Jira Data Center',
      currentUser: parseJiraUser(myself)
    }
  }

  async getIssueSummary(issueKey: string): Promise<JiraIssueSummary | null> {
    const key = issueKey.trim().toUpperCase()
    if (!key) return null
    try {
      const raw = await this.requestJson(
        `/rest/api/2/issue/${encodeURIComponent(key)}?fields=summary,status,issuetype`
      )
      const obj = asRecord(raw)
      const fields = asRecord(obj.fields)
      return {
        key: asString(obj.key) || key,
        summary: asString(fields.summary),
        status: asString(asRecord(fields.status).name) || 'Unknown',
        issueType: asString(asRecord(fields.issuetype).name) || 'Issue',
        url: `${this.baseUrl}/browse/${encodeURIComponent(key)}`
      }
    } catch {
      return null
    }
  }
}
