// Minimal ambient typings for Node built-ins used by the trusted-worker process,
// keeping the plugin zero-dependency with no node_modules required.
declare module 'node:child_process' {
  export function execFile(
    file: string,
    args: readonly string[],
    options: { timeout?: number; windowsHide?: boolean },
    callback: (error: Error | null, stdout: string, stderr: string) => void
  ): void
}

declare module 'node:util' {
  export function promisify(
    fn: (
      file: string,
      args: readonly string[],
      options: { timeout?: number; windowsHide?: boolean },
      callback: (error: Error | null, stdout: string, stderr: string) => void
    ) => void
  ): (
    file: string,
    args: readonly string[],
    options?: { timeout?: number; windowsHide?: boolean }
  ) => Promise<{ stdout: string; stderr: string }>
}
