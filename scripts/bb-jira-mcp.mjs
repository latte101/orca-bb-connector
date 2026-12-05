#!/usr/bin/env node
/**
 * Zero-dependency MCP stdio server for self-hosted Bitbucket Data Center & Jira Data Center.
 *
 * Contributed automatically by the Orca Bitbucket Connector plugin (`contributes.mcpServers`),
 * so Orca agents and Orca Bots (using SOUL.md templates) can call Bitbucket DC and Jira DC
 * tools natively from any workspace or bot home directory.
 *
 * Environment variables (injected by the plugin's `agent.launch.before` hook when enabled,
 * or provided directly via shell environment):
 *   BITBUCKET_URL              - e.g. https://bitbucket.company.com
 *   BITBUCKET_TOKEN            - Bitbucket HTTP Access Token (Bearer)
 *   BITBUCKET_DEFAULT_PROJECT  - Optional default Bitbucket project key
 *   BITBUCKET_DEFAULT_REPO     - Optional default Bitbucket repo slug
 *   JIRA_URL                   - e.g. https://jira.company.com
 *   JIRA_TOKEN                 - Jira Personal Access Token (Bearer)
 *   JIRA_PROJECT_KEY           - Optional default Jira project key
 *
 * Semi-autonomous guardrails enforced at the tool boundary:
 *   - No PR merge tool, no remote branch deletion tool, no Jira issue close/delete tool.
 */

import { createInterface } from 'node:readline'

const SERVER_INFO = {
  name: 'bitbucket-jira',
  version: '0.4.0'
}

const TOOLS = [
  {
    name: 'bitbucket_list_prs',
    description:
      'List pull requests from self-hosted Bitbucket Data Center for a specific project/repo or from your dashboard (role AUTHOR/REVIEWER).',
    inputSchema: {
      type: 'object',
      properties: {
        projectKey: { type: 'string', description: 'Bitbucket project key (e.g. CORE). Omit to query dashboard PRs.' },
        repoSlug: { type: 'string', description: 'Bitbucket repository slug. Required when projectKey is provided.' },
        state: { type: 'string', enum: ['OPEN', 'MERGED', 'DECLINED', 'ALL'], description: 'PR state filter (default OPEN).' },
        role: { type: 'string', enum: ['AUTHOR', 'REVIEWER', 'PARTICIPANT'], description: 'Dashboard role filter when projectKey/repoSlug are omitted.' },
        limit: { type: 'number', description: 'Max pull requests to return (default 25, max 50).' }
      }
    }
  },
  {
    name: 'bitbucket_get_pr',
    description:
      'Get detailed information and comments for a Bitbucket Data Center pull request.',
    inputSchema: {
      type: 'object',
      required: ['prId'],
      properties: {
        projectKey: { type: 'string', description: 'Bitbucket project key (defaults to BITBUCKET_DEFAULT_PROJECT).' },
        repoSlug: { type: 'string', description: 'Bitbucket repo slug (defaults to BITBUCKET_DEFAULT_REPO).' },
        prId: { type: 'number', description: 'Pull request ID.' }
      }
    }
  },
  {
    name: 'bitbucket_get_pr_changes',
    description: 'List changed files (ADD/MODIFY/DELETE/MOVE) in a Bitbucket Data Center pull request.',
    inputSchema: {
      type: 'object',
      required: ['prId'],
      properties: {
        projectKey: { type: 'string', description: 'Bitbucket project key (defaults to BITBUCKET_DEFAULT_PROJECT).' },
        repoSlug: { type: 'string', description: 'Bitbucket repo slug (defaults to BITBUCKET_DEFAULT_REPO).' },
        prId: { type: 'number', description: 'Pull request ID.' }
      }
    }
  },
  {
    name: 'bitbucket_get_pr_diff',
    description: 'Fetch unified diff text for a changed file in a Bitbucket Data Center pull request.',
    inputSchema: {
      type: 'object',
      required: ['prId', 'filePath'],
      properties: {
        projectKey: { type: 'string', description: 'Bitbucket project key (defaults to BITBUCKET_DEFAULT_PROJECT).' },
        repoSlug: { type: 'string', description: 'Bitbucket repo slug (defaults to BITBUCKET_DEFAULT_REPO).' },
        prId: { type: 'number', description: 'Pull request ID.' },
        filePath: { type: 'string', description: 'Path of the file in the repository.' }
      }
    }
  },
  {
    name: 'bitbucket_get_commit_builds',
    description:
      'Fetch Jenkins/Bamboo CI build statuses for a commit SHA on Bitbucket Data Center.',
    inputSchema: {
      type: 'object',
      required: ['commitId'],
      properties: {
        projectKey: { type: 'string', description: 'Bitbucket project key (defaults to BITBUCKET_DEFAULT_PROJECT).' },
        repoSlug: { type: 'string', description: 'Bitbucket repo slug (defaults to BITBUCKET_DEFAULT_REPO).' },
        commitId: { type: 'string', description: 'Full commit SHA.' }
      }
    }
  },
  {
    name: 'bitbucket_add_pr_comment',
    description: 'Post a top-level comment or threaded reply on a Bitbucket Data Center pull request.',
    inputSchema: {
      type: 'object',
      required: ['prId', 'text'],
      properties: {
        projectKey: { type: 'string', description: 'Bitbucket project key (defaults to BITBUCKET_DEFAULT_PROJECT).' },
        repoSlug: { type: 'string', description: 'Bitbucket repo slug (defaults to BITBUCKET_DEFAULT_REPO).' },
        prId: { type: 'number', description: 'Pull request ID.' },
        text: { type: 'string', description: 'Markdown comment text.' },
        parentId: { type: 'number', description: 'Optional parent comment ID to reply to.' }
      }
    }
  },
  {
    name: 'bitbucket_set_pr_review',
    description:
      'Set your review status (APPROVED, NEEDS_WORK, or UNAPPROVED) on a Bitbucket Data Center pull request.',
    inputSchema: {
      type: 'object',
      required: ['prId', 'status'],
      properties: {
        projectKey: { type: 'string', description: 'Bitbucket project key (defaults to BITBUCKET_DEFAULT_PROJECT).' },
        repoSlug: { type: 'string', description: 'Bitbucket repo slug (defaults to BITBUCKET_DEFAULT_REPO).' },
        prId: { type: 'number', description: 'Pull request ID.' },
        status: { type: 'string', enum: ['APPROVED', 'NEEDS_WORK', 'UNAPPROVED'] }
      }
    }
  },
  {
    name: 'bitbucket_create_pr',
    description:
      'Create a new pull request on self-hosted Bitbucket Data Center from an existing feature branch.',
    inputSchema: {
      type: 'object',
      required: ['fromBranch', 'toBranch', 'title'],
      properties: {
        projectKey: { type: 'string', description: 'Bitbucket project key (defaults to BITBUCKET_DEFAULT_PROJECT).' },
        repoSlug: { type: 'string', description: 'Bitbucket repo slug (defaults to BITBUCKET_DEFAULT_REPO).' },
        fromBranch: { type: 'string', description: 'Source branch name (e.g. feat/ENG-123).' },
        toBranch: { type: 'string', description: 'Target branch name (e.g. main).' },
        title: { type: 'string', description: 'Pull request title.' },
        description: { type: 'string', description: 'Pull request Markdown description.' },
        reviewers: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional list of Bitbucket reviewer usernames.'
        }
      }
    }
  },
  {
    name: 'jira_search_issues',
    description: 'Search issues in self-hosted Jira Data Center using JQL.',
    inputSchema: {
      type: 'object',
      properties: {
        jql: { type: 'string', description: 'JQL query (defaults to open issues in JIRA_PROJECT_KEY).' },
        maxResults: { type: 'number', description: 'Max issues to return (default 25, max 50).' }
      }
    }
  },
  {
    name: 'jira_get_issue',
    description: 'Get full details, description, labels, and comments for a self-hosted Jira Data Center issue.',
    inputSchema: {
      type: 'object',
      required: ['issueKey'],
      properties: {
        issueKey: { type: 'string', description: 'Jira issue key (e.g. ENG-123).' }
      }
    }
  },
  {
    name: 'jira_add_comment',
    description: 'Add a comment to a self-hosted Jira Data Center issue (does not close or modify status).',
    inputSchema: {
      type: 'object',
      required: ['issueKey', 'text'],
      properties: {
        issueKey: { type: 'string', description: 'Jira issue key (e.g. ENG-123).' },
        text: { type: 'string', description: 'Comment text.' }
      }
    }
  },
  {
    name: 'jira_add_labels',
    description: 'Add one or more non-destructive labels to a self-hosted Jira Data Center issue.',
    inputSchema: {
      type: 'object',
      required: ['issueKey', 'labels'],
      properties: {
        issueKey: { type: 'string', description: 'Jira issue key (e.g. ENG-123).' },
        labels: {
          type: 'array',
          items: { type: 'string' },
          description: 'Labels to add (e.g. ["spec-drafted", "pr-opened"]).'
        }
      }
    }
  }
]

function envVar(name) {
  return (process.env[name] || '').trim()
}

function requireBitbucket() {
  const baseUrl = envVar('BITBUCKET_URL').replace(/\/+$/, '')
  const token = envVar('BITBUCKET_TOKEN')
  if (!baseUrl || !token) {
    throw new Error(
      'Bitbucket credentials not available. Configure Bitbucket URL & HTTP Access Token in Orca Bitbucket Connector Settings (with "Share credentials with Orca Agents & Bots" enabled), or export BITBUCKET_URL and BITBUCKET_TOKEN.'
    )
  }
  return { baseUrl, token }
}

function requireJira() {
  const baseUrl = envVar('JIRA_URL').replace(/\/+$/, '')
  const token = envVar('JIRA_TOKEN')
  if (!baseUrl || !token) {
    throw new Error(
      'Jira credentials not available. Configure Jira URL & Personal Access Token in Orca Bitbucket Connector Settings (with "Share credentials with Orca Agents & Bots" enabled), or export JIRA_URL and JIRA_TOKEN.'
    )
  }
  return { baseUrl, token }
}

function resolveRepo(args) {
  const projectKey = String(args.projectKey || envVar('BITBUCKET_DEFAULT_PROJECT')).trim()
  const repoSlug = String(args.repoSlug || envVar('BITBUCKET_DEFAULT_REPO')).trim()
  if (!projectKey || !repoSlug) {
    throw new Error('projectKey and repoSlug are required (or set BITBUCKET_DEFAULT_PROJECT and BITBUCKET_DEFAULT_REPO).')
  }
  return { projectKey, repoSlug }
}

async function httpJson(baseUrl, token, path, init = {}) {
  const url = `${baseUrl}${path}`
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/json'
  }
  let body
  if (init.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(init.body)
  }
  const res = await fetch(url, { method: init.method || 'GET', headers, body })
  const text = await res.text()
  let data = null
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = text
    }
  }
  if (!res.ok) {
    const detail = typeof data === 'string' ? data : JSON.stringify(data)
    throw new Error(`HTTP ${res.status} ${res.statusText} for ${path}: ${detail}`)
  }
  return { data, headers: res.headers }
}

function repoBase(projectKey, repoSlug) {
  return `/rest/api/1.0/projects/${encodeURIComponent(projectKey)}/repos/${encodeURIComponent(repoSlug)}`
}

async function callTool(name, args = {}) {
  if (name === 'bitbucket_list_prs') {
    const { baseUrl, token } = requireBitbucket()
    const limit = Math.min(50, Math.max(1, Number(args.limit || 25)))
    const state = args.state && args.state !== 'ALL' ? `state=${encodeURIComponent(args.state)}` : ''
    if (args.projectKey && args.repoSlug) {
      const q = [state || 'state=OPEN', `limit=${limit}`].filter(Boolean).join('&')
      const { data } = await httpJson(baseUrl, token, `${repoBase(args.projectKey, args.repoSlug)}/pull-requests?${q}`)
      return data.values || []
    }
    const role = args.role ? `role=${encodeURIComponent(args.role)}` : ''
    const q = [state, role, `limit=${limit}`].filter(Boolean).join('&')
    const { data } = await httpJson(baseUrl, token, `/rest/api/1.0/dashboard/pull-requests?${q}`)
    return data.values || []
  }

  if (name === 'bitbucket_get_pr') {
    const { baseUrl, token } = requireBitbucket()
    const { projectKey, repoSlug } = resolveRepo(args)
    const prId = Number(args.prId)
    const [prRes, actRes] = await Promise.all([
      httpJson(baseUrl, token, `${repoBase(projectKey, repoSlug)}/pull-requests/${prId}`),
      httpJson(baseUrl, token, `${repoBase(projectKey, repoSlug)}/pull-requests/${prId}/activities?limit=100`)
    ])
    const comments = (actRes.data.values || [])
      .filter((a) => a.action === 'COMMENTED' && a.comment)
      .map((a) => ({
        id: a.comment.id,
        author: a.comment.author?.displayName || a.comment.author?.name,
        text: a.comment.text,
        path: a.commentAnchor?.path,
        line: a.commentAnchor?.line,
        state: a.comment.state
      }))
    return { pr: prRes.data, comments }
  }

  if (name === 'bitbucket_get_pr_changes') {
    const { baseUrl, token } = requireBitbucket()
    const { projectKey, repoSlug } = resolveRepo(args)
    const { data } = await httpJson(
      baseUrl,
      token,
      `${repoBase(projectKey, repoSlug)}/pull-requests/${Number(args.prId)}/changes?limit=200`
    )
    return (data.values || []).map((c) => ({
      type: c.type,
      path: c.path?.toString || ''
    }))
  }

  if (name === 'bitbucket_get_pr_diff') {
    const { baseUrl, token } = requireBitbucket()
    const { projectKey, repoSlug } = resolveRepo(args)
    const encodedPath = String(args.filePath)
      .split('/')
      .map((s) => encodeURIComponent(s))
      .join('/')
    const { data } = await httpJson(
      baseUrl,
      token,
      `${repoBase(projectKey, repoSlug)}/pull-requests/${Number(args.prId)}/diff/${encodedPath}?contextLines=3&withComments=false`
    )
    const lines = []
    for (const d of data.diffs || []) {
      lines.push(`--- a/${d.source?.toString || '/dev/null'}`)
      lines.push(`+++ b/${d.destination?.toString || '/dev/null'}`)
      for (const h of d.hunks || []) {
        lines.push(`@@ -${h.sourceLine},${h.sourceSpan} +${h.destinationLine},${h.destinationSpan} @@`)
        for (const seg of h.segments || []) {
          const p = seg.type === 'ADDED' ? '+' : seg.type === 'REMOVED' ? '-' : ' '
          for (const l of seg.lines || []) lines.push(`${p}${l.line || ''}`)
        }
      }
    }
    return lines.join('\n') || '(No textual diff available)'
  }

  if (name === 'bitbucket_get_commit_builds') {
    const { baseUrl, token } = requireBitbucket()
    const commitId = encodeURIComponent(String(args.commitId))
    if (args.projectKey && args.repoSlug) {
      try {
        const { data } = await httpJson(
          baseUrl,
          token,
          `${repoBase(args.projectKey, args.repoSlug)}/commits/${commitId}/builds?limit=50`
        )
        if ((data.values || []).length > 0) return data.values
      } catch {
        // fallback below
      }
    }
    const { data } = await httpJson(baseUrl, token, `/rest/build-status/1.0/commits/${commitId}?limit=50`)
    return data.values || []
  }

  if (name === 'bitbucket_add_pr_comment') {
    const { baseUrl, token } = requireBitbucket()
    const { projectKey, repoSlug } = resolveRepo(args)
    const body = { text: String(args.text) }
    if (args.parentId !== undefined) body.parent = { id: Number(args.parentId) }
    const { data } = await httpJson(
      baseUrl,
      token,
      `${repoBase(projectKey, repoSlug)}/pull-requests/${Number(args.prId)}/comments`,
      { method: 'POST', body }
    )
    return data
  }

  if (name === 'bitbucket_set_pr_review') {
    const { baseUrl, token } = requireBitbucket()
    const { projectKey, repoSlug } = resolveRepo(args)
    const status = String(args.status).toUpperCase()
    if (!['APPROVED', 'NEEDS_WORK', 'UNAPPROVED'].includes(status)) {
      throw new Error('status must be APPROVED, NEEDS_WORK, or UNAPPROVED')
    }
    const { headers } = await httpJson(baseUrl, token, '/rest/api/1.0/dashboard/pull-requests?limit=1')
    const username = decodeURIComponent(headers.get('x-ausername') || '').trim()
    if (!username) throw new Error('Could not resolve Bitbucket user from X-AUSERNAME header.')
    const { data } = await httpJson(
      baseUrl,
      token,
      `${repoBase(projectKey, repoSlug)}/pull-requests/${Number(args.prId)}/participants/${encodeURIComponent(username)}`,
      {
        method: 'PUT',
        body: { user: { name: username }, approved: status === 'APPROVED', status }
      }
    )
    return data
  }

  if (name === 'bitbucket_create_pr') {
    const { baseUrl, token } = requireBitbucket()
    const { projectKey, repoSlug } = resolveRepo(args)
    const repo = { slug: repoSlug, project: { key: projectKey } }
    const body = {
      title: String(args.title),
      description: String(args.description || ''),
      state: 'OPEN',
      open: true,
      closed: false,
      fromRef: { id: `refs/heads/${String(args.fromBranch).replace(/^refs\/heads\//, '')}`, repository: repo },
      toRef: { id: `refs/heads/${String(args.toBranch).replace(/^refs\/heads\//, '')}`, repository: repo }
    }
    if (Array.isArray(args.reviewers) && args.reviewers.length > 0) {
      body.reviewers = args.reviewers.map((u) => ({ user: { name: String(u).trim() } }))
    }
    const { data } = await httpJson(baseUrl, token, `${repoBase(projectKey, repoSlug)}/pull-requests`, {
      method: 'POST',
      body
    })
    return data
  }

  if (name === 'jira_search_issues') {
    const { baseUrl, token } = requireJira()
    const defaultProj = envVar('JIRA_PROJECT_KEY')
    const jql = String(
      args.jql ||
        (defaultProj
          ? `project = ${defaultProj} AND statusCategory != Done ORDER BY updated DESC`
          : 'statusCategory != Done ORDER BY updated DESC')
    )
    const maxResults = Math.min(50, Math.max(1, Number(args.maxResults || 25)))
    const { data } = await httpJson(
      baseUrl,
      token,
      `/rest/api/2/search?jql=${encodeURIComponent(jql)}&maxResults=${maxResults}&fields=summary,status,priority,assignee,labels,updated,issuetype`
    )
    return data.issues || []
  }

  if (name === 'jira_get_issue') {
    const { baseUrl, token } = requireJira()
    const { data } = await httpJson(
      baseUrl,
      token,
      `/rest/api/2/issue/${encodeURIComponent(String(args.issueKey))}`
    )
    return data
  }

  if (name === 'jira_add_comment') {
    const { baseUrl, token } = requireJira()
    const { data } = await httpJson(
      baseUrl,
      token,
      `/rest/api/2/issue/${encodeURIComponent(String(args.issueKey))}/comment`,
      { method: 'POST', body: { body: String(args.text) } }
    )
    return data
  }

  if (name === 'jira_add_labels') {
    const { baseUrl, token } = requireJira()
    const labels = (Array.isArray(args.labels) ? args.labels : [])
      .map((l) => String(l).trim())
      .filter(Boolean)
    if (labels.length === 0) throw new Error('labels array must contain at least one label')
    await httpJson(
      baseUrl,
      token,
      `/rest/api/2/issue/${encodeURIComponent(String(args.issueKey))}`,
      { method: 'PUT', body: { update: { labels: labels.map((l) => ({ add: l })) } } }
    )
    return { ok: true, issueKey: args.issueKey, added: labels }
  }

  throw new Error(`Unknown tool: ${name}`)
}

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`)
}

async function handleMessage(msg) {
  if (!msg || typeof msg !== 'object') return
  const { id, method, params } = msg

  if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
    return
  }

  if (method === 'initialize') {
    send({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: params?.protocolVersion || '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO
      }
    })
    return
  }

  if (method === 'ping') {
    send({ jsonrpc: '2.0', id, result: {} })
    return
  }

  if (method === 'tools/list') {
    send({ jsonrpc: '2.0', id, result: { tools: TOOLS } })
    return
  }

  if (method === 'tools/call') {
    try {
      const output = await callTool(params?.name, params?.arguments || {})
      send({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(output, null, 2) }]
        }
      })
    } catch (error) {
      send({
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }]
        }
      })
    }
    return
  }

  if (id !== undefined) {
    send({
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` }
    })
  }
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })
rl.on('line', (line) => {
  const trimmed = line.trim()
  if (!trimmed) return
  try {
    const parsed = JSON.parse(trimmed)
    void handleMessage(parsed)
  } catch {
    // Ignore malformed lines
  }
})
