import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

export type BitbucketRepoRef = {
  host: string
  projectKey: string
  repoSlug: string
}

/**
 * Parses a Git remote URL or Bitbucket browse URL into `{ host, projectKey, repoSlug }`.
 * Supports Bitbucket Data Center / Server HTTPS (including context paths like `/bitbucket/scm/...`),
 * SSH (`ssh://git@host:7999/PROJ/repo.git`), SCP-style SSH (`git@host:PROJ/repo.git`),
 * browse URLs (`/projects/PROJ/repos/repo`), and personal repos (`~username`).
 *
 * When `configuredBaseUrl` is provided, rejects remotes whose host does not match it.
 */
export function parseBitbucketRemote(
  remoteUrl: string,
  configuredBaseUrl?: string
): BitbucketRepoRef | null {
  const trimmed = remoteUrl.trim()
  if (!trimmed) return null

  let host = ''
  let rawPath = ''

  // SCP-style SSH: git@bitbucket.example.com:PROJ/repo.git
  const scpMatch = /^(?:[^@/\s]+@)?([^:/\s]+):([^/].*)$/.exec(trimmed)
  if (scpMatch && !trimmed.includes('://')) {
    host = scpMatch[1].toLowerCase()
    rawPath = '/' + scpMatch[2]
  } else {
    try {
      const parsed = new URL(trimmed)
      host = parsed.hostname.toLowerCase()
      rawPath = parsed.pathname
    } catch {
      return null
    }
  }

  if (!host) return null

  if (configuredBaseUrl) {
    try {
      const configuredHost = new URL(configuredBaseUrl).hostname.toLowerCase()
      if (configuredHost && host !== configuredHost) return null
    } catch {
      // Ignore malformed configuredBaseUrl; caller validates it separately.
    }
  }

  const segments = rawPath
    .split('/')
    .map((s) => decodeURIComponent(s).trim())
    .filter(Boolean)

  if (segments.length < 2) return null

  let projectKey = ''
  let repoSlug = ''

  // Format: [...context]/scm/<projectKey>/<repoSlug>.git
  const scmIdx = segments.lastIndexOf('scm')
  if (scmIdx !== -1 && segments.length >= scmIdx + 3) {
    projectKey = segments[scmIdx + 1]
    repoSlug = segments[scmIdx + 2]
  } else {
    // Format: [...context]/projects/<projectKey>/repos/<repoSlug>
    const projectsIdx = segments.lastIndexOf('projects')
    const reposIdx = segments.lastIndexOf('repos')
    if (
      projectsIdx !== -1 &&
      reposIdx === projectsIdx + 2 &&
      segments.length >= reposIdx + 2
    ) {
      projectKey = segments[projectsIdx + 1]
      repoSlug = segments[reposIdx + 1]
    } else {
      // Format: [...context]/users/<user>/repos/<repoSlug>
      const usersIdx = segments.lastIndexOf('users')
      if (
        usersIdx !== -1 &&
        reposIdx === usersIdx + 2 &&
        segments.length >= reposIdx + 2
      ) {
        projectKey = segments[usersIdx + 1].startsWith('~')
          ? segments[usersIdx + 1]
          : `~${segments[usersIdx + 1]}`
        repoSlug = segments[reposIdx + 1]
      } else {
        // SSH format: ssh://git@host:7999/<projectKey>/<repoSlug>.git
        projectKey = segments[segments.length - 2]
        repoSlug = segments[segments.length - 1]
      }
    }
  }

  repoSlug = repoSlug.replace(/\.git$/i, '')
  if (!projectKey || !repoSlug) return null

  // Personal project keys (~slug) keep original case; normal project keys are uppercase in Bitbucket DC.
  const normalizedProject = projectKey.startsWith('~')
    ? projectKey
    : projectKey.toUpperCase()

  return {
    host,
    projectKey: normalizedProject,
    repoSlug
  }
}

/**
 * Reads the primary Git remote URL (`origin`, or the first configured remote) for a local directory.
 */
export async function detectGitRemote(repoPath: string): Promise<string | null> {
  if (!repoPath) return null
  try {
    const { stdout } = await execFileAsync(
      'git',
      ['-C', repoPath, 'remote', 'get-url', 'origin'],
      { timeout: 3000, windowsHide: true }
    )
    const url = stdout.trim()
    if (url) return url
  } catch {
    // Fallback to checking any configured remote.
  }

  try {
    const { stdout } = await execFileAsync('git', ['-C', repoPath, 'remote'], {
      timeout: 3000,
      windowsHide: true
    })
    const firstRemote = stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean)
    if (!firstRemote) return null
    const urlResult = await execFileAsync(
      'git',
      ['-C', repoPath, 'remote', 'get-url', firstRemote],
      { timeout: 3000, windowsHide: true }
    )
    return urlResult.stdout.trim() || null
  } catch {
    return null
  }
}

/**
 * Generates a clean Orca worktree name for a Bitbucket pull request.
 */
export function makePrWorktreeName(prId: number, branch: string): string {
  const cleaned = branch
    .replace(/^refs\/heads\//, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
  return cleaned ? `pr-${prId}-${cleaned}` : `pr-${prId}`
}
