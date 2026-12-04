import { assert, test } from 'orca/testing'
import { makePrWorktreeName, parseBitbucketRemote } from './git.ts'

test('parses Bitbucket Data Center HTTPS, context-path, SSH, SCP, browse, and personal remotes', () => {
  assert.deepEqual(parseBitbucketRemote('https://bitbucket.corp.internal/scm/core/web-app.git'), {
    host: 'bitbucket.corp.internal',
    projectKey: 'CORE',
    repoSlug: 'web-app'
  })

  assert.deepEqual(
    parseBitbucketRemote('https://alice@bitbucket.corp.internal/bitbucket/scm/ENG/payments.git'),
    {
      host: 'bitbucket.corp.internal',
      projectKey: 'ENG',
      repoSlug: 'payments'
    }
  )

  assert.deepEqual(
    parseBitbucketRemote('ssh://git@bitbucket.corp.internal:7999/plat/orca-plugin.git'),
    {
      host: 'bitbucket.corp.internal',
      projectKey: 'PLAT',
      repoSlug: 'orca-plugin'
    }
  )

  assert.deepEqual(parseBitbucketRemote('git@bitbucket.corp.internal:DATA/pipeline.git'), {
    host: 'bitbucket.corp.internal',
    projectKey: 'DATA',
    repoSlug: 'pipeline'
  })

  assert.deepEqual(
    parseBitbucketRemote('https://bitbucket.corp.internal/scm/~jsmith/sandbox.git'),
    {
      host: 'bitbucket.corp.internal',
      projectKey: '~jsmith',
      repoSlug: 'sandbox'
    }
  )

  assert.deepEqual(
    parseBitbucketRemote('https://bitbucket.corp.internal/projects/OPS/repos/terraform/browse'),
    {
      host: 'bitbucket.corp.internal',
      projectKey: 'OPS',
      repoSlug: 'terraform'
    }
  )
})

test('rejects remotes from non-matching hosts when configuredBaseUrl is set', () => {
  assert.equal(
    parseBitbucketRemote('https://github.com/org/repo.git', 'https://bitbucket.corp.internal'),
    null
  )
  assert.deepEqual(
    parseBitbucketRemote(
      'ssh://git@bitbucket.corp.internal:7999/APP/backend.git',
      'https://bitbucket.corp.internal/bitbucket'
    ),
    {
      host: 'bitbucket.corp.internal',
      projectKey: 'APP',
      repoSlug: 'backend'
    }
  )
})

test('formats clean Orca worktree names for PR branches', () => {
  assert.equal(makePrWorktreeName(42, 'feature/BIT-123_oauth-login'), 'pr-42-feature-bit-123-oauth-login')
  assert.equal(makePrWorktreeName(7, 'refs/heads/fix/ci'), 'pr-7-fix-ci')
})
