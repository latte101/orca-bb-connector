import { assert, test } from 'orca/testing'
import { BOT_TEMPLATES, buildBotPrompt, buildBotSoulMarkdown } from './bots.ts'
import { JiraClient } from './jira.ts'

test('defines all 7 stack-tailored bot templates with semi-autonomous guardrails', () => {
  const ids = BOT_TEMPLATES.map((t) => t.id)
  assert.deepEqual(ids, [
    'pr-review',
    'workspace-cleanup',
    'oncall-handoff',
    'docs-upkeep',
    'spec-drafting',
    'backlog-cleanup',
    'hands-off'
  ])

  const ctx = {
    bitbucketUrl: 'https://bb.corp.internal',
    defaultProject: 'CORE',
    defaultRepo: 'web-platform',
    jiraUrl: 'https://jira.corp.internal',
    jiraProjectKey: 'ENG',
    specsProject: 'ARCH',
    specsRepo: 'engineering-specs'
  }

  for (const template of BOT_TEMPLATES) {
    const prompt = buildBotPrompt(template.id, ctx)
    assert.match(prompt, /bb\.corp\.internal/)
    assert.match(prompt, /jira\.corp\.internal/)
    assert.match(prompt, /ARCH\/engineering-specs/)
    assert.match(prompt, /TypeScript \/ JavaScript/)
    assert.match(prompt, /Jenkins \/ Bamboo/)
    assert.match(prompt, /### Never/)

    const soul = buildBotSoulMarkdown(template.id, ctx)
    assert.match(soul, /^# /)
    assert.match(soul, /## Never/)
    assert.match(soul, /Store secrets, tokens, or credentials/)
  }
})

test('JiraClient authenticates with Bearer PAT and returns server info', async () => {
  const seenAuth: (string | null)[] = []
  const mockFetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    seenAuth.push(new Headers(init?.headers).get('authorization'))
    if (url.endsWith('/rest/api/2/myself')) {
      return new Response(
        JSON.stringify({ name: 'dev', key: 'dev', displayName: 'Dev Engineer' }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    }
    if (url.endsWith('/rest/api/2/serverInfo')) {
      return new Response(
        JSON.stringify({ version: '9.12.4', serverTitle: 'Corp Jira DC' }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    }
    return new Response('{}', { status: 404 })
  }

  const client = new JiraClient(
    { baseUrl: 'https://jira.corp.internal/', token: 'jira-pat-999' },
    mockFetch as typeof fetch
  )
  const info = await client.testConnection()
  assert.equal(info.version, '9.12.4')
  assert.equal(info.serverTitle, 'Corp Jira DC')
  assert.equal(info.currentUser?.displayName, 'Dev Engineer')
  assert.ok(seenAuth.every((a) => a === 'Bearer jira-pat-999'))
})
