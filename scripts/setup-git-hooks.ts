import { chmodSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import process from 'node:process'

function runGit(args: string[]): void {
  const result = spawnSync('git', args, { stdio: 'pipe', encoding: 'utf8' })
  if (result.status !== 0) {
    const message = result.stderr?.trim() || result.stdout?.trim() || `git ${args.join(' ')} failed`
    throw new Error(message)
  }
}

function isGitRepository(): boolean {
  const result = spawnSync('git', ['rev-parse', '--is-inside-work-tree'], { encoding: 'utf8' })
  return result.status === 0
}

function ensureExecutable(path: string): void {
  if (existsSync(path)) {
    chmodSync(path, 0o755)
  }
}

function main(): void {
  if (!isGitRepository()) {
    console.log('Hook setup skipped: not a git repository.')
    return
  }

  runGit(['config', 'core.hooksPath', '.githooks'])
  ensureExecutable(join(process.cwd(), '.githooks', 'pre-commit'))
  ensureExecutable(join(process.cwd(), '.githooks', 'pre-push'))
  console.log('Git hooks configured at .githooks')
}

main()
