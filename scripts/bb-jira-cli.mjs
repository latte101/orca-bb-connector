#!/usr/bin/env node
/**
 * Zero-dependency Bitbucket Data Center + Jira Data Center CLI for Orca Bots & Automations.
 *
 * Auth via environment variables (never hardcoded):
 *   BITBUCKET_URL   - e.g. https://bitbucket.company.com
 *   BITBUCKET_TOKEN - Bitbucket HTTP Access Token (Bearer)
 *   JIRA_URL        - e.g. https://jira.company.com
 *   JIRA_TOKEN      - Jira Personal Access Token (Bearer)
 *
 * Intentionally enforces semi-autonomous guardrails:
 *   - Allowed: read PRs/diffs/builds, comment, set review status, open draft/feature PRs,
 *              search/read Jira issues, add Jira comments and labels.
 *   - Disallowed (not implemented): auto-merge PRs, delete remote branches, close/delete Jira issues.
 */

const [, , service, command, ...rest] = process.argv

function parseFlags(args) {
  const flags = {}
  const positional = []
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg.startsWith('--')) {
      const key = arg.slice(2)
      const next = args[i + 1]
      if (next !== undefined && !next.startsWith('--')) {
        flags[key] = next
        i++
      } else {
        flags[key] = 'true'
      }
    } else {
      positional.push(arg)
    }
  }
  return { flags, positional }
}

function requireEnv(name) {
  const val = (process.env[name] || '').trim()
  if (!val) {
    console.error(`Missing required environment variable: ${name}`)
    process.exit(2)
  }
  return val.replace(/\/+$/, '')
}

async function apiRequest(baseUrl, token, path, init = {}) {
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
  const res = await fetch(url, {
    method: init.method || 'GET',
    headers,
    body
  })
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
    console.error(`HTTP ${res.status} ${res.statusText} for ${url}`)
    if (data) console.error(typeof data === 'string' ? data : JSON.stringify(data, null, 2))
    process.exit(1)
  }
  return { data, headers: res.headers }
}

function usage() {
  console.log(`Usage:
  Bitbucket Data Center (requires BITBUCKET_URL, BITBUCKET_TOKEN):
    node scripts/bb-jira-cli.mjs bb prs [--project KEY --repo SLUG] [--state OPEN|MERGED|DECLINED|ALL] [--role AUTHOR|REVIEWER]
    node scripts/bb-jira-cli.mjs bb pr-view --project KEY --repo SLUG --pr ID
    node scripts/bb-jira-cli.mjs bb pr-changes --project KEY --repo SLUG --pr ID
    node scripts/bb-jira-cli.mjs bb pr-builds --project KEY --repo SLUG --commit SHA
    node scripts/bb-jira-cli.mjs bb pr-comment --project KEY --repo SLUG --pr ID --text "comment" [--parent ID]
    node scripts/bb-jira-cli.mjs bb pr-review --project KEY --repo SLUG --pr ID --status APPROVED|NEEDS_WORK|UNAPPROVED
    node scripts/bb-jira-cli.mjs bb pr-create --project KEY --repo SLUG --from BRANCH --to BRANCH --title "Title" [--desc "Body"]

  Jira Data Center (requires JIRA_URL, JIRA_TOKEN):
    node scripts/bb-jira-cli.mjs jira search --jql "project = ENG AND labels = needs-spec" [--max 25]
    node scripts/bb-jira-cli.mjs jira issue --key ENG-123
    node scripts/bb-jira-cli.mjs jira comment --key ENG-123 --text "Spec PR opened: https://..."
    node scripts/bb-jira-cli.mjs jira label --key ENG-123 --add spec-drafted
`)
}

async function runBitbucket(cmd, flags) {
  const baseUrl = requireEnv('BITBUCKET_URL')
  const token = requireEnv('BITBUCKET_TOKEN')
  const repoBase = (p, r) => `/rest/api/1.0/projects/${encodeURIComponent(p)}/repos/${encodeURIComponent(r)}`

  if (cmd === 'prs') {
    const state = flags.state && flags.state !== 'ALL' ? `state=${encodeURIComponent(flags.state)}` : ''
    if (flags.project && flags.repo) {
      const q = [state || 'state=OPEN', 'limit=50'].filter(Boolean).join('&')
      const { data } = await apiRequest(baseUrl, token, `${repoBase(flags.project, flags.repo)}/pull-requests?${q}`)
      console.log(JSON.stringify(data.values || [], null, 2))
      return
    }
    const role = flags.role ? `role=${encodeURIComponent(flags.role)}` : ''
    const q = [state, role, 'limit=50'].filter(Boolean).join('&')
    const { data } = await apiRequest(baseUrl, token, `/rest/api/1.0/dashboard/pull-requests?${q}`)
    console.log(JSON.stringify(data.values || [], null, 2))
    return
  }

  if (cmd === 'pr-view') {
    const { data } = await apiRequest(baseUrl, token, `${repoBase(flags.project, flags.repo)}/pull-requests/${flags.pr}`)
    console.log(JSON.stringify(data, null, 2))
    return
  }

  if (cmd === 'pr-changes') {
    const { data } = await apiRequest(baseUrl, token, `${repoBase(flags.project, flags.repo)}/pull-requests/${flags.pr}/changes?limit=200`)
    console.log(JSON.stringify(data.values || [], null, 2))
    return
  }

  if (cmd === 'pr-builds') {
    try {
      const { data } = await apiRequest(baseUrl, token, `${repoBase(flags.project, flags.repo)}/commits/${encodeURIComponent(flags.commit)}/builds?limit=50`)
      if ((data.values || []).length > 0) {
        console.log(JSON.stringify(data.values, null, 2))
        return
      }
    } catch {
      // Fallback to universal build-status 1.0 API
    }
    const { data } = await apiRequest(baseUrl, token, `/rest/build-status/1.0/commits/${encodeURIComponent(flags.commit)}?limit=50`)
    console.log(JSON.stringify(data.values || [], null, 2))
    return
  }

  if (cmd === 'pr-comment') {
    const body = { text: flags.text }
    if (flags.parent) body.parent = { id: Number(flags.parent) }
    const { data } = await apiRequest(baseUrl, token, `${repoBase(flags.project, flags.repo)}/pull-requests/${flags.pr}/comments`, {
      method: 'POST',
      body
    })
    console.log(JSON.stringify(data, null, 2))
    return
  }

  if (cmd === 'pr-review') {
    const status = String(flags.status || '').toUpperCase()
    if (!['APPROVED', 'NEEDS_WORK', 'UNAPPROVED'].includes(status)) {
      console.error('--status must be APPROVED, NEEDS_WORK, or UNAPPROVED')
      process.exit(2)
    }
    const { headers } = await apiRequest(baseUrl, token, '/rest/api/1.0/dashboard/pull-requests?limit=1')
    const username = decodeURIComponent(headers.get('x-ausername') || '').trim()
    if (!username) {
      console.error('Could not determine authenticated Bitbucket user from X-AUSERNAME header.')
      process.exit(1)
    }
    const { data } = await apiRequest(
      baseUrl,
      token,
      `${repoBase(flags.project, flags.repo)}/pull-requests/${flags.pr}/participants/${encodeURIComponent(username)}`,
      {
        method: 'PUT',
        body: { user: { name: username }, approved: status === 'APPROVED', status }
      }
    )
    console.log(JSON.stringify(data, null, 2))
    return
  }

  if (cmd === 'pr-create') {
    const repo = { slug: flags.repo, project: { key: flags.project } }
    const { data } = await apiRequest(baseUrl, token, `${repoBase(flags.project, flags.repo)}/pull-requests`, {
      method: 'POST',
      body: {
        title: flags.title,
        description: flags.desc || '',
        state: 'OPEN',
        open: true,
        closed: false,
        fromRef: { id: `refs/heads/${String(flags.from).replace(/^refs\/heads\//, '')}`, repository: repo },
        toRef: { id: `refs/heads/${String(flags.to).replace(/^refs\/heads\//, '')}`, repository: repo }
      }
    })
    console.log(JSON.stringify(data, null, 2))
    return
  }

  usage()
  process.exit(2)
}

async function runJira(cmd, flags) {
  const baseUrl = requireEnv('JIRA_URL')
  const token = requireEnv('JIRA_TOKEN')

  if (cmd === 'search') {
    const jql = encodeURIComponent(flags.jql || 'ORDER BY updated DESC')
    const max = Number(flags.max || 25)
    const { data } = await apiRequest(
      baseUrl,
      token,
      `/rest/api/2/search?jql=${jql}&maxResults=${max}&fields=summary,status,priority,assignee,labels,updated,issuetype`
    )
    console.log(JSON.stringify(data.issues || [], null, 2))
    return
  }

  if (cmd === 'issue') {
    const { data } = await apiRequest(baseUrl, token, `/rest/api/2/issue/${encodeURIComponent(flags.key)}`)
    console.log(JSON.stringify(data, null, 2))
    return
  }

  if (cmd === 'comment') {
    const { data } = await apiRequest(baseUrl, token, `/rest/api/2/issue/${encodeURIComponent(flags.key)}/comment`, {
      method: 'POST',
      body: { body: flags.text }
    })
    console.log(JSON.stringify(data, null, 2))
    return
  }

  if (cmd === 'label') {
    const labels = String(flags.add || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    if (labels.length === 0) {
      console.error('--add requires one or more comma-separated labels')
      process.exit(2)
    }
    await apiRequest(baseUrl, token, `/rest/api/2/issue/${encodeURIComponent(flags.key)}`, {
      method: 'PUT',
      body: { update: { labels: labels.map((l) => ({ add: l })) } }
    })
    console.log(JSON.stringify({ ok: true, key: flags.key, added: labels }, null, 2))
    return
  }

  usage()
  process.exit(2)
}

const { flags } = parseFlags(rest)
if (service === 'bb') {
  await runBitbucket(command, flags)
} else if (service === 'jira') {
  await runJira(command, flags)
} else {
  usage()
  process.exit(service ? 2 : 0)
}
