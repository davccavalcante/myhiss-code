import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

type GuardMode = 'staged' | 'range'

type GuardConfig = {
  mode: GuardMode
  range: string | null
}

const blockedPathMatchers: Array<(path: string) => boolean> = [
  (path) => path === '.env',
  (path) => path.endsWith('/.env'),
  (path) => path.startsWith('.env.') && path !== '.env.local' && path !== '.env.local.example',
  (path) => path.includes('/.env.') && !path.endsWith('/.env.local') && !path.endsWith('/.env.local.example'),
  (path) => path === 'INFO.md',
  (path) => path.endsWith('/INFO.md'),
  (path) => path === '.myhiss',
  (path) => path.startsWith('.myhiss/'),
  (path) => path.includes('/.myhiss/'),
]

const secretKeyPattern = /(api[_-]?key|token|secret|password|private[_-]?key)/i
const knownTokenPattern = /(sk-[a-zA-Z0-9]{20,}|ghp_[a-zA-Z0-9]{30,}|xox[baprs]-[a-zA-Z0-9-]{20,}|AIza[0-9A-Za-z-_]{20,})/

function runGit(args: string[]): string {
  const result = spawnSync('git', args, { encoding: 'utf8' })
  if (result.status !== 0) {
    const message = result.stderr?.trim() || result.stdout?.trim() || `git ${args.join(' ')} failed`
    throw new Error(message)
  }
  return result.stdout ?? ''
}

function isGitRepository(): boolean {
  const result = spawnSync('git', ['rev-parse', '--is-inside-work-tree'], { encoding: 'utf8' })
  return result.status === 0
}

function parseConfig(args: string[]): GuardConfig {
  const rangeIndex = args.findIndex((arg) => arg === '--range')
  if (rangeIndex !== -1) {
    const range = args[rangeIndex + 1] ?? null
    if (!range) {
      throw new Error('Missing value for --range')
    }
    return {
      mode: 'range',
      range,
    }
  }
  if (args.includes('--staged')) {
    return {
      mode: 'staged',
      range: null,
    }
  }
  return {
    mode: 'staged',
    range: null,
  }
}

function parseNullSeparated(output: string): string[] {
  return output
    .split('\u0000')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
}

function readChangedPaths(config: GuardConfig): string[] {
  if (config.mode === 'range' && config.range) {
    return parseNullSeparated(runGit(['diff', '--name-only', '--diff-filter=ACMR', '-z', config.range]))
  }
  return parseNullSeparated(runGit(['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z']))
}

function readPatch(config: GuardConfig): string {
  if (config.mode === 'range' && config.range) {
    return runGit(['diff', '--unified=0', '--no-color', config.range])
  }
  return runGit(['diff', '--cached', '--unified=0', '--no-color'])
}

export function isAllowedPlaceholder(value: string): boolean {
  const normalized = value.trim().toLowerCase()
  const unwrapped =
    (normalized.startsWith("'") && normalized.endsWith("'")) ||
      (normalized.startsWith('"') && normalized.endsWith('"'))
      ? normalized.slice(1, -1).trim()
      : normalized
  return (
    normalized.length === 0 ||
    normalized === "''" ||
    normalized === '""' ||
    unwrapped === '<your_key>' ||
    unwrapped === '<your_key_here>' ||
    unwrapped === 'your_key_here' ||
    unwrapped === 'replace_me' ||
    unwrapped === 'changeme' ||
    unwrapped === 'placeholder' ||
    unwrapped === 'sua_chave'
  )
}

export function isBlockedSecretPath(path: string): boolean {
  return blockedPathMatchers.some((matcher) => matcher(path))
}

export function findPathViolations(paths: string[]): string[] {
  return paths.filter((path) => isBlockedSecretPath(path))
}

export function findSecretLineViolations(patch: string): string[] {
  const violations: string[] = []
  const lines = patch.split(/\r?\n/g)
  for (const line of lines) {
    if (!line.startsWith('+') || line.startsWith('+++')) {
      continue
    }
    const addedLine = line.slice(1).trim()
    if (addedLine.length === 0) {
      continue
    }
    if (knownTokenPattern.test(addedLine)) {
      violations.push(`High-confidence token pattern: ${addedLine.slice(0, 140)}`)
      continue
    }
    const assignmentMatch = addedLine.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/)
    if (!assignmentMatch) {
      continue
    }
    const key = assignmentMatch[1] ?? ''
    const value = assignmentMatch[2] ?? ''
    if (!secretKeyPattern.test(key)) {
      continue
    }
    if (!isAllowedPlaceholder(value)) {
      violations.push(`Sensitive assignment: ${key}=***`)
    }
  }
  return violations
}

export function main(): void {
  if (!isGitRepository()) {
    console.log('Secret guard skipped: not a git repository.')
    return
  }

  const config = parseConfig(process.argv.slice(2))
  const changedPaths = readChangedPaths(config)
  const patch = readPatch(config)
  const pathViolations = findPathViolations(changedPaths)
  const lineViolations = findSecretLineViolations(patch)

  if (pathViolations.length === 0 && lineViolations.length === 0) {
    console.log('Secret guard passed.')
    return
  }

  if (pathViolations.length > 0) {
    console.error('Blocked secret file paths detected:')
    for (const entry of pathViolations) {
      console.error(`- ${entry}`)
    }
  }

  if (lineViolations.length > 0) {
    console.error('Potential secret content detected in added lines:')
    for (const entry of lineViolations) {
      console.error(`- ${entry}`)
    }
  }

  process.exit(1)
}

const isExecutedDirectly =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isExecutedDirectly) {
  main()
}
